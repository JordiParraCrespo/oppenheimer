import type {
  ListingOffer,
  ListingShipping,
  ProductListing,
} from './domain/bot-product-lookup.policy';

/** JSON-LD blocks read from one page, at most. */
const BLOCKS_MAX = 20;
/** Listings kept from one page, at most: a category page lists many. */
const LISTINGS_MAX = 40;

const JSON_LD =
  /<script\b[^>]*\btype\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi;

/** Fields schema.org names a variant attribute by. */
const ATTRIBUTE_FIELDS = ['color', 'size', 'material', 'pattern'] as const;

/**
 * A retailer page's product structured data (schema.org JSON-LD:
 * `Product`, `ProductGroup` with `hasVariant`, `Offer`, `AggregateOffer`,
 * `OfferShippingDetails`) as `product_lookup`'s listings. It only reads
 * what the page states: a field that is missing stays null, and a group's
 * own offers are marked as the family's, never copied onto a variant. A
 * variant takes its group's name, brand and model where it states none,
 * since those say who the product is, not what it costs.
 */
export class BotProductOfferMapper {
  /** The JSON-LD blocks in a page's HTML, as their text. */
  static structuredDataOf(html: string): string[] {
    const blocks: string[] = [];
    for (const match of html.matchAll(JSON_LD)) {
      if (blocks.length >= BLOCKS_MAX) break;
      blocks.push(match[1].trim());
    }
    return blocks;
  }

  /** Every product the blocks describe; a block that is not JSON is skipped. */
  static listingsOf(blocks: readonly string[]): ProductListing[] {
    const listings: ProductListing[] = [];
    for (const block of blocks) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(block);
      } catch {
        continue;
      }
      for (const node of topNodes(parsed)) listings.push(...productsOf(node));
    }
    return listings.slice(0, LISTINGS_MAX);
  }
}

type Json = Record<string, unknown>;

function asRecord(value: unknown): Json | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : null;
}

function asList(value: unknown): unknown[] {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

function typesOf(node: Json): string[] {
  return asList(node['@type']).filter((type): type is string => typeof type === 'string');
}

/** The nodes a block holds at its top: an array, a `@graph`, a page's `mainEntity`. */
function topNodes(value: unknown): Json[] {
  return asList(value).flatMap((item) => {
    const node = asRecord(item);
    if (!node) return [];
    const graph = asList(node['@graph']);
    if (graph.length > 0) return topNodes(graph);
    const main = asRecord(node.mainEntity);
    return main && !typesOf(node).some(isProductType) ? topNodes(main) : [node];
  });
}

function isProductType(type: string): boolean {
  return type === 'Product' || type === 'ProductGroup' || type === 'IndividualProduct';
}

function productsOf(node: Json): ProductListing[] {
  const types = typesOf(node);
  if (types.includes('ProductGroup')) {
    const group = listingOf(node, null);
    const variants = asList(node.hasVariant)
      .map(asRecord)
      .filter((variant): variant is Json => variant !== null)
      .map((variant) => listingOf(variant, group));
    const own = group.offers.length > 0 ? [{ ...group, pricing: 'group' as const }] : [];
    return [...variants, ...own];
  }
  return types.some(isProductType) ? [listingOf(node, null)] : [];
}

function listingOf(node: Json, group: ProductListing | null): ProductListing {
  const offers = asList(node.offers)
    .map(asRecord)
    .filter((offer): offer is Json => offer !== null);
  const range = offers.some((offer) => typesOf(offer).includes('AggregateOffer'));
  const condition = schemaName(node.itemCondition);
  return {
    name: text(node.name) ?? group?.name ?? null,
    ownName: text(node.name),
    groupName: group?.name ?? null,
    brand: text(node.brand) ?? nameOf(node.brand) ?? group?.brand ?? null,
    model: text(node.model) ?? nameOf(node.model),
    mpn: text(node.mpn),
    groupModel: group ? (group.model ?? group.groupModel) : null,
    sku: text(node.sku),
    gtin: text(node.gtin) ?? text(node.gtin13) ?? text(node.gtin14) ?? text(node.gtin12) ?? null,
    attributes: attributesOf(node),
    url: text(node.url),
    pricing: range ? 'range' : 'variant',
    offers: offers
      .map(offerOf)
      .map((offer) => ({ ...offer, condition: offer.condition ?? condition })),
  };
}

function attributesOf(node: Json): Record<string, string> {
  const attributes: Record<string, string> = {};
  for (const property of asList(node.additionalProperty)) {
    const record = asRecord(property);
    const name = record && text(record.name);
    const value = record && text(record.value);
    if (name && value) attributes[name.toLowerCase()] = value;
  }
  for (const field of ATTRIBUTE_FIELDS) {
    const value = text(node[field]) ?? nameOf(node[field]);
    if (value) attributes[field] = value;
  }
  return attributes;
}

function offerOf(offer: Json): ListingOffer {
  const specification = sellingPriceOf(offer.priceSpecification);
  return {
    price: priceOf(offer.price ?? specification?.price),
    currency: text(offer.priceCurrency) ?? (specification && text(specification.priceCurrency)),
    availability: schemaName(offer.availability),
    condition: schemaName(offer.itemCondition),
    seller: nameOf(offer.seller),
    priceValidUntil: text(offer.priceValidUntil),
    shipping: asList(offer.shippingDetails)
      .map(asRecord)
      .filter((details): details is Json => details !== null)
      .map(shippingOf),
    url: text(offer.url),
  };
}

/**
 * The price a buyer pays among an offer's price specifications: never a
 * struck-through or list price (`priceType`), which is what it was, not
 * what it is.
 */
function sellingPriceOf(value: unknown): Json | null {
  const specifications = asList(value)
    .map(asRecord)
    .filter((specification): specification is Json => specification !== null);
  return (
    specifications.find((specification) => {
      const type = schemaName(specification.priceType);
      return type === null || !/strikethrough|listprice|msrp|srp|minimumadvertised/i.test(type);
    }) ?? null
  );
}

function shippingOf(details: Json): ListingShipping {
  const rate = asRecord(asList(details.shippingRate)[0]);
  const destinations = asList(details.shippingDestination).flatMap((destination) => {
    const region = asRecord(destination);
    // Part of a country only when the page names the part: an empty region is none.
    const regional = Boolean(
      region &&
        [region.addressRegion, region.postalCode, region.postalCodePrefix, region.postalCodeRange]
          .flatMap(asList)
          .some((part) => text(part) !== null || asRecord(part) !== null),
    );
    return asList(region?.addressCountry ?? destination)
      .map((country) => text(country) ?? nameOf(country))
      .filter((country): country is string => country !== null)
      .map((country) => ({ country: country.toUpperCase(), regional }));
  });
  return {
    destinations,
    rate: rate ? amountOf(rate.value) : null,
    currency: rate ? text(rate.currency) : null,
    doesNotShip: details.doesNotShip === true || details.doesNotShip === 'true',
  };
}

/** A price as schema.org writes it: a number, or digits with one decimal point. */
function priceOf(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? value : null;
  if (typeof value !== 'string') return null;
  const match = /^\s*(\d{1,7})(?:[.,](\d{1,2}))?\s*$/.exec(value);
  const price = match ? Number(`${match[1]}.${match[2] ?? '0'}`) : 0;
  return price > 0 ? price : null;
}

/** A shipping rate: a price, where a stated zero is free shipping. */
function amountOf(value: unknown): number | null {
  if (value === 0) return 0;
  if (typeof value === 'string' && /^\s*0+(?:[.,]0+)?\s*$/.test(value)) return 0;
  return priceOf(value);
}

/** `https://schema.org/InStock` as `InStock`, written as text or as `{ "@id": … }`. */
function schemaName(value: unknown): string | null {
  const record = asRecord(value);
  const said = record ? (text(record['@id']) ?? text(record.name)) : text(value);
  if (!said) return null;
  return said.replace(/^https?:\/\/schema\.org\//i, '').replace(/^schema:/i, '') || null;
}

function nameOf(value: unknown): string | null {
  const record = asRecord(asList(value)[0]);
  return record ? text(record.name) : null;
}

function text(value: unknown): string | null {
  if (typeof value === 'number') return String(value);
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}
