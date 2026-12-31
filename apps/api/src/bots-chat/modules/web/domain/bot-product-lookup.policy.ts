import { CALENDAR_DAY_PARTS_PATTERN } from '@oppenheimer/shared/automations';
import { minorUnits, roundHalfUp, sumExact, toFixedExact } from '@oppenheimer/shared/decimal';
import { Duration, Time } from '@oppenheimer/shared/time';
import type { BotStepCause } from '../../../domain/messages/bot-step-cause.policy';
import { promptText } from '../../../domain/tools/bot-prompt-text.policy';
import { sharedCause } from './web-reason.policy';

/**
 * `product_lookup`'s rules: which listing on a retailer's page is the exact
 * product and variant asked for, which of its offers are verified, and
 * what the answer says. Read-only; nothing here buys or watches a price.
 *
 * Product identity (the model, the variant's attributes, SKU and GTIN) is
 * kept apart from each merchant offer (seller, stock, price, shipping,
 * currency, address, when it was checked). An offer is verified only when it
 * hangs off a listing whose model and every asked attribute the page itself
 * states, and the offer states its own price, currency and stock. Nothing
 * missing is filled in: no stated stock is not in stock, no stated shipping
 * is unknown shipping, never free, and a family's price (a product group's
 * own offer, a price range) is never a variant's.
 */

/** A market `product_lookup` can check: its currency and the words its pages use. */
interface Market {
  code: string;
  name: string;
  currency: string;
  /** The most hours its clocks run ahead of UTC (summer time). */
  aheadOfUtcHours: number;
}

/** Spain first; another market is a row here, its words in `COLOR_WORDS`. */
const MARKETS: readonly Market[] = [
  { code: 'ES', name: 'Spain', currency: 'EUR', aheadOfUtcHours: 2 },
];

/** What a person may call a market. */
const MARKET_NAMES: Readonly<Record<string, string>> = {
  es: 'ES',
  esp: 'ES',
  spain: 'ES',
  espana: 'ES',
};

/** Colour words a Spanish page uses, onto the English one a person may ask in. */
const COLOR_WORDS: Readonly<Record<string, string>> = {
  blanco: 'white',
  blanca: 'white',
  negro: 'black',
  negra: 'black',
  gris: 'grey',
  gray: 'grey',
  plata: 'silver',
  plateado: 'silver',
  azul: 'blue',
  rojo: 'red',
  roja: 'red',
  verde: 'green',
  rosa: 'pink',
  dorado: 'gold',
  amarillo: 'yellow',
  morado: 'purple',
};

/** Attribute names a person or a page may spell differently. */
const ATTRIBUTE_NAMES: Readonly<Record<string, string>> = {
  colour: 'color',
  colors: 'color',
  colores: 'color',
  capacidad: 'capacity',
  talla: 'size',
  tamano: 'size',
};

/**
 * Words that, right after the model asked for, make it another model: a
 * "Saros 10R Pro" is not a "Saros 10R", nor a "Galaxy S24+" or "S24 Edge" a
 * "Galaxy S24". Only the next word counts: later in a name they are specs
 * or sizes ("Blanco XL", "pantalla edge-to-edge"). The list cannot be whole.
 */
const OTHER_MODEL_WORDS = new Set([
  'pro',
  'max',
  'maxv',
  'plus',
  'ultra',
  'lite',
  'mini',
  'se',
  'fe',
  'edge',
  'xl',
  'neo',
  'fold',
  'flip',
]);

/**
 * Words that, right before the model or right after it, make a listing
 * something sold for or with it ("Carcasa Galaxy S24", "Galaxy S24 Fundas",
 * "Saros 10R Combo"): accessory names lead with the accessory, so a word
 * later in the name ("…negro, con cargador") does not count.
 */
const NOT_THE_PRODUCT_WORDS = new Set([
  'accesorio',
  'accesorios',
  'accessory',
  'accessories',
  'adaptador',
  'adapter',
  'bateria',
  'baterias',
  'battery',
  'brush',
  'bundle',
  'cable',
  'cargador',
  'carcasa',
  'carcasas',
  'case',
  'cepillo',
  'cepillos',
  'charger',
  'combo',
  'correa',
  'cover',
  'cristal',
  'filter',
  'filtro',
  'filtros',
  'funda',
  'fundas',
  'glass',
  'kit',
  'mopa',
  'mopas',
  'pack',
  'protector',
  'protectores',
  'recambio',
  'recambios',
  'replacement',
  'repuesto',
  'repuestos',
  'skin',
  'soporte',
  'strap',
  'templado',
]);

/**
 * Words that, anywhere before the model, make the listing something for it
 * ("Funda para Saros 10R", "Spigen Liquid Air for Samsung Galaxy S24",
 * "Compatible con Samsung Galaxy S24"). "con" and "with" alone are not
 * among them: "Smartphone con IA Galaxy S24" is the phone.
 */
const FOR_WORDS = new Set([
  'para',
  'for',
  'compatible',
  'fits',
  'apto',
  'apta',
  'disenado',
  'disenada',
  'designed',
]);

/** Words in a name that say the item is not new, whatever its offer's condition says. */
const NOT_NEW_WORDS = new Set([
  'reacondicionado',
  'reacondicionada',
  'refurbished',
  'renewed',
  'reconditioned',
  'seminuevo',
  'seminueva',
  'usado',
  'usada',
  'used',
  'segunda',
]);

/** A stated condition that is the product new (`NewCondition`, "new", "nuevo"); any other is not. */
const NEW_CONDITION = /^(new(condition)?|nuev[oa])$/i;

/**
 * Billing terms that make a price one payment of a plan or a subscription:
 * a billing term at all, or a price per unit of time (UN/CEFACT `MON`,
 * `ANN`, `WEE`, `DAY`, or the words in English or Spanish).
 */
const PERIODIC =
  /\b(billing|MON|ANN|WEE|DAY|month|monthly|mes|mensual|year|yearly|año|anual|week|semana)\b/i;

/** schema.org availability that can be bought now. */
const IN_STOCK = new Set(['InStock', 'LimitedAvailability', 'OnlineOnly']);

/** What the bot asked for. */
export interface ProductQuery {
  model: string;
  variant: Readonly<Record<string, string>>;
  market: Market;
  maxPrice?: number;
}

/** One way a listing's shipping is stated: where to, and what it costs there. */
export interface ListingShipping {
  /**
   * Where it goes, as ISO country codes upper case; empty when the page
   * names none. `regional` is a part of the country (a region, postal
   * codes), whose rate is not the country's.
   */
  destinations: readonly { country: string; regional: boolean }[];
  rate: number | null;
  currency: string | null;
  doesNotShip: boolean;
  /** A rate for a members' tier (`validForMemberTier`), not anyone's. */
  membersOnly: boolean;
}

/** One offer as the page states it, before anything is verified. */
export interface ListingOffer {
  price: number | null;
  currency: string | null;
  /** The schema.org availability's own name (`InStock`), or null when not stated. */
  availability: string | null;
  seller: string | null;
  priceValidUntil: string | null;
  /** When the price specification the price came from stops holding, or starts. */
  priceValidThrough: string | null;
  /** When the offer itself stops holding (its own `validThrough`). */
  offerValidThrough: string | null;
  /** When the offer, and the price specification its price came from, start to hold. */
  priceValidFrom: readonly string[];
  /**
   * The billing terms of the price specification the price came from, as
   * stated (`billing` for a duration or increment, then its unit), or null.
   */
  billing: string | null;
  /** The price is a members' tier (`validForMemberTier`), not anyone's. */
  membersOnly: boolean;
  /** Where the offer holds (`eligibleRegion`), upper case; null when not stated. */
  eligibleRegions: readonly string[] | null;
  /** Where it does not (`ineligibleRegion`). */
  ineligibleRegions: readonly string[];
  /** The schema.org item condition's own name (`NewCondition`), or null when not stated. */
  condition: string | null;
  shipping: readonly ListingShipping[];
  url: string | null;
}

/** One product on a page: who it is, and what it is offered at. */
export interface ProductListing {
  /** What the answer calls it: its own name, else its group's. */
  name: string | null;
  /** The identity fields as the page states them, the listing's own apart from its group's. */
  ownName: string | null;
  groupName: string | null;
  brand: string | null;
  model: string | null;
  mpn: string | null;
  groupModel: string | null;
  sku: string | null;
  gtin: string | null;
  /** Variant attributes, keys lower case (`color`). */
  attributes: Readonly<Record<string, string>>;
  url: string | null;
  /**
   * `group` for a product group's own offers, `range` for an aggregate
   * offer: neither is a price for one variant.
   */
  pricing: 'variant' | 'group' | 'range';
  offers: readonly ListingOffer[];
}

/** An offer that passed every check. */
export interface VerifiedOffer {
  retailer: string;
  seller: string | null;
  availability: string;
  /** Null when the page does not state it; a stated used or refurbished one is never verified. */
  condition: string | null;
  price: number;
  currency: string;
  /** Shipping to the market, when the page states it; null when it does not. */
  shipping: number | null;
  /** The price with shipping, only when shipping is stated. */
  deliveredTotal: number | null;
  url: string;
  checkedAt: Date;
  sku: string | null;
  gtin: string | null;
}

/** What one page came to. */
export interface PageVerdict {
  verified: VerifiedOffer[];
  /** Why each listing or offer was left out, in words for the model. */
  discarded: string[];
}

/**
 * One page asked about: what it came to, or why it was not read, in words for
 * the model (`failed`) and for the person's chat (`cause`).
 */
export interface PageOutcome {
  url: string;
  verdict: PageVerdict | { failed: string; cause: BotStepCause };
}

/**
 * Why a lookup read no page at all, for the person's chat: the pages' cause
 * when they share one; null when it read a page.
 */
export function whyNoneRead(pages: readonly PageOutcome[]): BotStepCause | null {
  const causes = pages.flatMap(({ verdict }) => ('failed' in verdict ? [verdict.cause] : []));
  if (causes.length < pages.length) return null;
  return sharedCause(causes, 'pages');
}

/**
 * The answer the model reads: a first line that says whether an offer
 * meets the ask (the limit is on the item price), then the offers and what
 * was left out, fenced by the caller as data since every name in them is the
 * page's. `at` writes a time in the sender's zone.
 */
export function lookupAnswer(
  query: ProductQuery,
  pages: readonly PageOutcome[],
  at: (time: Date) => string,
): { summary: string; details: string } {
  const verified = pages
    .flatMap((page) => ('verified' in page.verdict ? page.verdict.verified : []))
    .sort((a, b) => a.price - b.price);
  const asked = {
    model: query.model,
    variant: variantLabel(query.variant),
    market: query.market.name,
  };
  const lines = [promptText('web/tools-product-lookup.verified-heading')];
  lines.push(...(verified.length > 0 ? verified.map((offer) => offerLine(offer, at)) : ['- none']));
  const left = pages.flatMap((page) =>
    'verified' in page.verdict
      ? page.verdict.discarded.map((why) => `- ${page.url}: ${why}`)
      : [`- ${page.url}: ${page.verdict.failed}`],
  );
  if (left.length > 0) lines.push(promptText('web/tools-product-lookup.left-out-heading'), ...left);
  return { summary: summaryOf(query, verified, asked), details: lines.join('\n') };
}

function summaryOf(
  query: ProductQuery,
  verified: readonly VerifiedOffer[],
  asked: { model: string; variant: string; market: string },
): string {
  const { currency } = query.market;
  if (verified.length === 0) return promptText('web/tools-product-lookup.none-verified', asked);
  if (query.maxPrice === undefined) {
    return promptText('web/tools-product-lookup.found', {
      ...asked,
      count: String(verified.length),
    });
  }
  const maxPrice = money(query.maxPrice, currency);
  const within = verified.filter((offer) => offer.price <= (query.maxPrice as number));
  if (within.length === 0) {
    const cheapest = verified[0];
    return promptText('web/tools-product-lookup.none-within', {
      ...asked,
      maxPrice,
      cheapest: money(cheapest.price, currency),
      retailer: cheapest.retailer,
    });
  }
  return promptText('web/tools-product-lookup.within', {
    ...asked,
    maxPrice,
    count: String(within.length),
  });
}

function offerLine(offer: VerifiedOffer, at: (time: Date) => string): string {
  const price = money(offer.price, offer.currency);
  const delivery =
    offer.shipping === null || offer.deliveredTotal === null
      ? promptText('web/tools-product-lookup.shipping-not-stated')
      : promptText('web/tools-product-lookup.delivered', {
          total: money(offer.deliveredTotal, offer.currency),
          shipping: money(offer.shipping, offer.currency),
        });
  const ids = [offer.sku && `SKU ${offer.sku}`, offer.gtin && `GTIN ${offer.gtin}`]
    .filter(Boolean)
    .join(', ');
  return `- ${promptText('web/tools-product-lookup.offer', {
    price,
    retailer: offer.retailer,
    seller: offer.seller ?? promptText('web/tools-product-lookup.seller-not-stated'),
    availability: offer.condition
      ? `${offer.availability}, ${offer.condition}`
      : `${offer.availability}, ${promptText('web/tools-product-lookup.condition-not-stated')}`,
    delivery,
    url: offer.url,
    ids: ids ? `${ids}, ` : '',
    checkedAt: at(offer.checkedAt),
  })}`;
}

function variantLabel(variant: Readonly<Record<string, string>>): string {
  const parts = Object.entries(variant).map(([name, value]) => `${attributeName(name)} ${value}`);
  return parts.length > 0 ? parts.join(', ') : 'any variant';
}

/** `10.90 EUR`: the amount at the digits its currency carries. */
function money(amount: number, currency: string): string {
  return `${toFixedExact(amount, minorUnits(currency))} ${currency}`;
}

/** The market `country` names, or null when `product_lookup` does not cover it yet. */
export function marketOf(country: string): Market | null {
  const key = fold(country).join('');
  const code = MARKET_NAMES[key] ?? key.toUpperCase();
  return MARKETS.find((market) => market.code === code) ?? null;
}

/** The markets covered, for the tool's description and its refusal. */
export function marketList(): string {
  return MARKETS.map((market) => `${market.name} (${market.code})`).join(', ');
}

/** Every listing on one page, judged against `query` as of `now`. */
export function verifyPage(
  query: ProductQuery,
  listings: readonly ProductListing[],
  page: { url: string; retailer: string },
  now: Date,
): PageVerdict {
  const verdict: PageVerdict = { verified: [], discarded: [] };
  if (listings.length === 0) {
    verdict.discarded.push(promptText('web/tools-product-lookup.no-structured-data'));
    return verdict;
  }
  for (const listing of listings) {
    const label = listing.ownName ?? listing.model ?? listing.name ?? listing.sku ?? 'a product';
    if (listing.pricing !== 'variant') {
      const why =
        listing.pricing === 'group'
          ? promptText('web/tools-product-lookup.group-price')
          : promptText('web/tools-product-lookup.range-price');
      verdict.discarded.push(`${label}: ${why}`);
      continue;
    }
    const identity = identityRefusal(query, listing);
    if (identity) {
      verdict.discarded.push(`${label}: ${identity}`);
      continue;
    }
    if (listing.offers.length === 0) {
      verdict.discarded.push(`${label}: ${promptText('web/tools-product-lookup.no-offer')}`);
      continue;
    }
    for (const offer of listing.offers) {
      const checked = verifyOffer(query, listing, offer, page, now);
      if (typeof checked === 'string') verdict.discarded.push(`${label}: ${checked}`);
      else verdict.verified.push(checked);
    }
  }
  return verdict;
}

/** Why `listing` is not the product and variant asked for, or null when it is. */
function identityRefusal(query: ProductQuery, listing: ProductListing): string | null {
  // A listing is known first by what it says of itself; only when none of
  // that names the model (a variant with only a code, or "Negro") is its
  // group asked. So a group's "Saros 10R" never outvotes a variant's own
  // "Saros 10R Pro", and a variant's code never hides its group's name.
  const naming = (fields: readonly (string | null)[]) =>
    fields.filter(isText).map((field) => namingOf(field, query.model, listing.brand));
  const own = naming([listing.ownName, listing.model, listing.mpn]);
  const refusesOwn = REFUSING.some((kind) => own.includes(kind));
  const verdicts =
    refusesOwn || own.includes('names') || !saysOnlyItsOptions(listing, query.model)
      ? own
      : [...own, ...naming([listing.groupName, listing.groupModel])];
  const refusal = REFUSING.find((kind) => verdicts.includes(kind));
  if (refusal === 'not-the-product') {
    return promptText('web/tools-product-lookup.not-the-product', { model: query.model });
  }
  if (refusal === 'not-new') return promptText('web/tools-product-lookup.not-new-name');
  if (refusal === 'other-model') {
    return promptText('web/tools-product-lookup.other-model', { model: query.model });
  }
  if (!verdicts.includes('names')) {
    return promptText('web/tools-product-lookup.model-not-stated', { model: query.model });
  }
  for (const [asked, wanted] of Object.entries(query.variant)) {
    const attribute = attributeName(asked);
    const stated = Object.entries(listing.attributes).find(
      ([name]) => attributeName(name) === attribute,
    )?.[1];
    if (stated === undefined) {
      return promptText('web/tools-product-lookup.variant-not-stated', { attribute });
    }
    if (!sameValue(stated, wanted)) {
      return promptText('web/tools-product-lookup.other-variant', {
        attribute,
        stated,
        wanted,
      });
    }
  }
  return null;
}

/**
 * Whether a variant's own fields say only which option of its group it is,
 * so the group's name is what names it: a name made of its own attribute
 * values and sizes ("Negro", "128 GB / Negro", "Blanco XL"), and a model or
 * MPN that is a code sharing no word with the model asked for. A short name
 * that names anything else ("S24 Ultra", "Pro - Blanco", "Funda Negro") is
 * not, and the listing is refused as not stating the model.
 */
function saysOnlyItsOptions(listing: ProductListing, model: string): boolean {
  const options = new Set(Object.values(listing.attributes).flatMap(fold));
  const wanted = new Set(fold(model));
  const nameIsOptions =
    listing.ownName === null ||
    fold(listing.ownName).every((word) => options.has(word) || SIZE_WORD.test(word));
  const codeIsCode = [listing.model, listing.mpn]
    .filter(isText)
    .every((code) => fold(code).every((word) => !wanted.has(word) && !OTHER_MODEL_WORDS.has(word)));
  return nameIsOptions && codeIsCode;
}

/** A size or a capacity in a variant's name: "128", "gb", "256gb", "1tb". */
const SIZE_WORD = /^(\d+([.,]\d+)?(gb|tb|mb|ml|l|w|cm|mm)?|gb|tb|mb|ml|cm|mm)$/;

/** What one identity field says of the model asked for. */
type Naming = 'names' | 'silent' | 'other-model' | 'not-the-product' | 'not-new';

/** The verdicts that refuse a listing, the one the answer gives first. */
const REFUSING: readonly Naming[] = ['not-the-product', 'not-new', 'other-model'];

/**
 * What `text` says of `model`: that it names it exactly (its words in a
 * row, no word after them that makes it another model), that it is
 * something for or with it, that it is not new, or nothing of it at all.
 * With the model's words not all in it, it is tried again without the
 * brand the model starts with ("Saros 10R" by Roborock names "Roborock
 * Saros 10R").
 */
function namingOf(text: string, model: string, brand: string | null): Naming {
  const words = fold(text);
  const wanted = fold(model);
  const at = runOf(words, wanted);
  if (at === -1) {
    const brandWords = fold(brand ?? '');
    const bare = wanted.slice(brandWords.length);
    if (
      brandWords.length > 0 &&
      bare.length > 0 &&
      brandWords.every((word, index) => wanted[index] === word)
    ) {
      return namingOf(text, bare.join(' '), null);
    }
    return words.some((word) => NOT_NEW_WORDS.has(word)) ? 'not-new' : 'silent';
  }
  const after = words.slice(at + wanted.length);
  const leading = words.slice(0, at);
  if (
    leading.some((word) => NOT_THE_PRODUCT_WORDS.has(word) || FOR_WORDS.has(word)) ||
    (after.length > 0 && NOT_THE_PRODUCT_WORDS.has(after[0]))
  ) {
    return 'not-the-product';
  }
  if (after.length > 0 && OTHER_MODEL_WORDS.has(after[0])) return 'other-model';
  if (words.some((word) => NOT_NEW_WORDS.has(word))) return 'not-new';
  return 'names';
}

/** Where `wanted`'s words start in a row in `words`, or -1. */
function runOf(words: readonly string[], wanted: readonly string[]): number {
  if (wanted.length === 0) return -1;
  for (let start = 0; start + wanted.length <= words.length; start++) {
    if (wanted.every((word, index) => words[start + index] === word)) return start;
  }
  return -1;
}

function isText(value: string | null): value is string {
  return value !== null && value.trim() !== '';
}

/** One offer verified, or why it is not. */
function verifyOffer(
  query: ProductQuery,
  listing: ProductListing,
  offer: ListingOffer,
  page: { url: string; retailer: string },
  now: Date,
): VerifiedOffer | string {
  const { currency } = query.market;
  if (offer.price === null) return promptText('web/tools-product-lookup.no-price');
  if (offer.currency?.toUpperCase() !== currency) {
    return promptText('web/tools-product-lookup.other-currency', {
      stated: offer.currency ?? 'none',
      currency,
    });
  }
  for (const said of [offer.priceValidUntil, offer.priceValidThrough, offer.offerValidThrough]) {
    if (!said) continue;
    const until = endOf(said, query.market);
    if (until === null || until.getTime() < now.getTime()) {
      return promptText('web/tools-product-lookup.stale', { until: said });
    }
  }
  for (const said of offer.priceValidFrom) {
    const from = new Date(said);
    if (Number.isNaN(from.getTime()) || from.getTime() > now.getTime()) {
      return promptText('web/tools-product-lookup.not-yet-valid', { from: said });
    }
  }
  if (offer.billing !== null && PERIODIC.test(offer.billing)) {
    return promptText('web/tools-product-lookup.periodic-price');
  }
  if (offer.membersOnly) return promptText('web/tools-product-lookup.members-only');
  const inMarket = (region: string) =>
    region === query.market.code || marketOf(region)?.code === query.market.code;
  if (
    (offer.eligibleRegions !== null && !offer.eligibleRegions.some(inMarket)) ||
    offer.ineligibleRegions.some(inMarket)
  ) {
    return promptText('web/tools-product-lookup.not-for-market', { market: query.market.name });
  }
  if (offer.condition !== null && !NEW_CONDITION.test(offer.condition)) {
    return promptText('web/tools-product-lookup.not-new', { condition: offer.condition });
  }
  if (offer.availability === null) return promptText('web/tools-product-lookup.stock-not-stated');
  if (!IN_STOCK.has(offer.availability)) {
    return promptText('web/tools-product-lookup.not-in-stock', {
      availability: offer.availability,
    });
  }
  const shipping = shippingTo(offer.shipping, query.market);
  if (shipping === 'not-shipped') {
    return promptText('web/tools-product-lookup.not-shipped', { market: query.market.name });
  }
  return {
    retailer: page.retailer,
    seller: offer.seller,
    availability: offer.availability,
    condition: offer.condition,
    price: offer.price,
    currency,
    shipping,
    deliveredTotal:
      shipping === null
        ? null
        : roundHalfUp(sumExact([offer.price, shipping]), minorUnits(currency)),
    url: offer.url ?? listing.url ?? page.url,
    checkedAt: now,
    sku: listing.sku,
    gtin: listing.gtin,
  };
}

/**
 * What shipping to `market` costs as the page states it: a number, null
 * when the page says nothing that covers it (unknown, not free), or
 * `not-shipped` when it states shipping only elsewhere, or none there.
 */
function shippingTo(
  shipping: readonly ListingShipping[],
  market: Market,
): number | null | 'not-shipped' {
  if (shipping.length === 0) return null;
  const covers = (way: ListingShipping) =>
    way.destinations.length === 0 ||
    way.destinations.some((destination) => destination.country === market.code);
  if (!shipping.some(covers)) return 'not-shipped';
  // A rate for part of the country (the islands, some postal codes) is not
  // the country's: it neither sets the price nor says Spain is not shipped to.
  const here = shipping.filter(
    (way) =>
      way.destinations.length === 0 ||
      way.destinations.some(
        (destination) => destination.country === market.code && !destination.regional,
      ),
  );
  if (here.length === 0) return null;
  if (here.every((way) => way.doesNotShip)) return 'not-shipped';
  // A members' rate is not what anyone pays; with none for anyone, shipping is unknown.
  const rates = here
    .filter((way) => !way.doesNotShip && !way.membersOnly && way.rate !== null)
    .filter((way) => way.currency === null || way.currency.toUpperCase() === market.currency)
    .map((way) => way.rate as number);
  return rates.length === 0 ? null : Math.min(...rates);
}

/**
 * When a `priceValidUntil` stops holding: a full time as written; a date
 * alone at the end of that day in the earliest zone the market keeps
 * (Spain's summer time, UTC+2), so it ends a little early, never late. A
 * date that is not on the calendar (February 30th) is no date.
 */
function endOf(until: string, market: Market): Date | null {
  const trimmed = until.trim();
  const day = CALENDAR_DAY_PARTS_PATTERN.exec(trimmed);
  if (!day) {
    const at = new Date(trimmed);
    return Number.isNaN(at.getTime()) ? null : at;
  }
  const [year, month, date] = day.slice(1).map(Number);
  const midnight = Date.UTC(year, month - 1, date + 1);
  const check = new Date(Date.UTC(year, month - 1, date));
  if (check.getUTCMonth() !== month - 1 || check.getUTCDate() !== date) return null;
  return Time.fromEpochMilliseconds(midnight)
    .subtract(Duration.hours(market.aheadOfUtcHours))
    .subtract(Duration.milliseconds(1))
    .toDate();
}

function attributeName(name: string): string {
  const key = fold(name).join('');
  return ATTRIBUTE_NAMES[key] ?? key;
}

/** Two attribute values the same once case, accents and the market's colour words are put aside. */
function sameValue(stated: string, wanted: string): boolean {
  const words = (value: string) =>
    fold(value)
      .map((word) => COLOR_WORDS[word] ?? word)
      .sort()
      .join(' ');
  return words(stated) === words(wanted);
}

/** Lower-case words with accents dropped, "+" as "plus": "Españá 10R+" is `['espana', '10r', 'plus']`. */
function fold(text: string): string[] {
  return text
    .normalize('NFKD')
    .replace(/\+/g, ' plus ')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}
