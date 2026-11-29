import { promptText } from './bot-prompt-text.policy';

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
}

/** Spain first; another market is a row here, its words in `COLOR_WORDS`. */
const MARKETS: readonly Market[] = [{ code: 'ES', name: 'Spain', currency: 'EUR' }];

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
 * Words that, anywhere after the model asked for, make it another model: a
 * "Saros 10R Pro" is not a "Saros 10R", nor a "Galaxy S24+" a "Galaxy S24".
 */
const OTHER_MODEL_WORDS = new Set(['pro', 'max', 'plus', 'ultra', 'lite', 'mini', 'se', 'fe']);

/**
 * Words that make a listing something sold with or for the product rather
 * than the product: a case, a battery, a bundle, in English or Spanish.
 */
const NOT_THE_PRODUCT_WORDS = new Set([
  'accesorio',
  'accesorios',
  'accessory',
  'accessories',
  'bateria',
  'battery',
  'bundle',
  'cargador',
  'case',
  'charger',
  'combo',
  'compatible',
  'cover',
  'filter',
  'filtro',
  'funda',
  'kit',
  'pack',
  'recambio',
  'recambios',
  'replacement',
  'repuesto',
  'repuestos',
]);

/**
 * Words that, before the model, make the listing something for it ("Funda
 * para Saros 10R", "Cepillo compatible con…"); a category before it ("Robot
 * aspirador Saros 10R") does not.
 */
const FOR_WORDS = new Set(['para', 'for', 'con', 'with', 'compatible', 'fits', 'apto', 'apta']);

/** schema.org conditions that are the product new; any other stated one is not. */
const NEW_CONDITION = 'NewCondition';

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
  /** ISO country codes, upper case; empty when the page names none. */
  countries: readonly string[];
  /**
   * The destination is part of a country (a region, postal codes), so its
   * rate is not the country's.
   */
  regional: boolean;
  rate: number | null;
  currency: string | null;
  doesNotShip: boolean;
}

/** One offer as the page states it, before anything is verified. */
export interface ListingOffer {
  price: number | null;
  currency: string | null;
  /** The schema.org availability's own name (`InStock`), or null when not stated. */
  availability: string | null;
  seller: string | null;
  priceValidUntil: string | null;
  /** The schema.org item condition's own name (`NewCondition`), or null when not stated. */
  condition: string | null;
  shipping: readonly ListingShipping[];
  url: string | null;
}

/** One product on a page: who it is, and what it is offered at. */
export interface ProductListing {
  name: string | null;
  brand: string | null;
  model: string | null;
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

/** One page asked about: what it came to, or why it was not read. */
export interface PageOutcome {
  url: string;
  verdict: PageVerdict | { failed: string };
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
  const maxPrice = `${money(query.maxPrice)} ${currency}`;
  const within = verified.filter((offer) => offer.price <= (query.maxPrice as number));
  if (within.length === 0) {
    const cheapest = verified[0];
    return promptText('web/tools-product-lookup.none-within', {
      ...asked,
      maxPrice,
      cheapest: `${money(cheapest.price)} ${currency}`,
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
  const price = `${money(offer.price)} ${offer.currency}`;
  const delivery =
    offer.shipping === null || offer.deliveredTotal === null
      ? promptText('web/tools-product-lookup.shipping-not-stated')
      : promptText('web/tools-product-lookup.delivered', {
          total: `${money(offer.deliveredTotal)} ${offer.currency}`,
          shipping: `${money(offer.shipping)} ${offer.currency}`,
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

function money(amount: number): string {
  return amount.toFixed(2);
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
    const label = listing.name ?? listing.model ?? listing.sku ?? 'a product';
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
  // The listing's own name decides when it has one: a model field may be
  // its group's, or a code, and never outvotes a name that says "Pro".
  const said = listing.name ?? listing.model;
  const branded = said && listing.brand ? `${listing.brand} ${said}` : null;
  if (!said || !(namesModel(said, query.model) || (branded && namesModel(branded, query.model)))) {
    return promptText('web/tools-product-lookup.other-model', { model: query.model });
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
  if (offer.priceValidUntil) {
    const until = endOf(offer.priceValidUntil);
    if (until === null || until.getTime() < now.getTime()) {
      return promptText('web/tools-product-lookup.stale', { until: offer.priceValidUntil });
    }
  }
  if (offer.condition !== null && offer.condition !== NEW_CONDITION) {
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
    deliveredTotal: shipping === null ? null : roundCents(offer.price + shipping),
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
    way.countries.length === 0 || way.countries.includes(market.code);
  if (!shipping.some(covers)) return 'not-shipped';
  // A rate for part of the country (the islands, some postal codes) is not
  // the country's: it neither sets the price nor says Spain is not shipped to.
  const here = shipping.filter((way) => covers(way) && !way.regional);
  if (here.length === 0) return null;
  if (here.every((way) => way.doesNotShip)) return 'not-shipped';
  const rates = here
    .filter((way) => !way.doesNotShip && way.rate !== null)
    .filter((way) => way.currency === null || way.currency.toUpperCase() === market.currency)
    .map((way) => way.rate as number);
  return rates.length === 0 ? null : Math.min(...rates);
}

/**
 * Whether `text` names `model` exactly, and is the product itself: the
 * model's words in a row, with no word before them that makes it something
 * for the model, no word
 * after them that makes it another model, and no word anywhere that makes
 * it an accessory or a bundle. It fails toward "not this model".
 */
function namesModel(text: string, model: string): boolean {
  const words = fold(text);
  const wanted = fold(model);
  if (wanted.length === 0) return false;
  if (words.some((word) => NOT_THE_PRODUCT_WORDS.has(word))) return false;
  for (let start = 0; start + wanted.length <= words.length; start++) {
    if (!wanted.every((word, index) => words[start + index] === word)) continue;
    const before = words.slice(0, start);
    const after = words.slice(start + wanted.length);
    return (
      !before.some((word) => FOR_WORDS.has(word)) &&
      !after.some((word) => OTHER_MODEL_WORDS.has(word))
    );
  }
  return false;
}

/** The end of the day a date-only `priceValidUntil` names, or the moment a full time names. */
function endOf(until: string): Date | null {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(until.trim());
  const at = new Date(day ? `${until.trim()}T23:59:59.999Z` : until);
  return Number.isNaN(at.getTime()) ? null : at;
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
    .replace(/\+/g, ' plus ')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

function roundCents(amount: number): number {
  return Math.round(amount * 100) / 100;
}
