/**
 * Retailer pages for `product_lookup`'s specs, as their HTML: each is the
 * smallest page that carries one case of issue #1141 in schema.org JSON-LD.
 */

function page(...blocks: unknown[]): string {
  const scripts = blocks
    .map((block) => `<script type="application/ld+json">${JSON.stringify(block)}</script>`)
    .join('\n');
  return `<!doctype html><html><head><title>Tienda</title>${scripts}</head><body>Comprar</body></html>`;
}

const SHIPS_TO_SPAIN = (value: number) => ({
  '@type': 'OfferShippingDetails',
  shippingRate: { '@type': 'MonetaryAmount', value, currency: 'EUR' },
  shippingDestination: { '@type': 'DefinedRegion', addressCountry: 'ES' },
});

/**
 * One product group whose variants differ in price and seller: black is
 * 549 € from the retailer itself, with shipping stated; white is 599 € from
 * a marketplace seller, with none stated. The group's own price range
 * starts at 549 €, a family price.
 */
export const SAROS_GROUP_PAGE = page({
  '@context': 'https://schema.org',
  '@type': 'ProductGroup',
  name: 'Roborock Saros 10R',
  brand: { '@type': 'Brand', name: 'Roborock' },
  productGroupID: 'saros-10r',
  variesBy: ['https://schema.org/color'],
  offers: {
    '@type': 'AggregateOffer',
    lowPrice: '549.00',
    highPrice: '599.00',
    priceCurrency: 'EUR',
  },
  hasVariant: [
    {
      '@type': 'Product',
      name: 'Roborock Saros 10R Negro',
      sku: 'S10R-BLK',
      gtin13: '6970995789012',
      color: 'Negro',
      url: 'https://tienda.example/saros-10r?color=negro',
      offers: {
        '@type': 'Offer',
        price: '549.00',
        priceCurrency: 'EUR',
        availability: 'https://schema.org/InStock',
        seller: { '@type': 'Organization', name: 'Tienda' },
        shippingDetails: SHIPS_TO_SPAIN(4.99),
      },
    },
    {
      '@type': 'Product',
      name: 'Roborock Saros 10R Blanco',
      sku: 'S10R-WHT',
      color: 'Blanco',
      url: 'https://tienda.example/saros-10r?color=blanco',
      offers: {
        '@type': 'Offer',
        price: 599,
        priceCurrency: 'EUR',
        availability: 'https://schema.org/InStock',
        seller: { '@type': 'Organization', name: 'TecnoMarket' },
      },
    },
  ],
});

/** A white listing with one offer per way an offer fails, and one that holds. */
export const WHITE_OFFERS_PAGE = page({
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'Product',
      name: 'Saros 10R',
      brand: { '@type': 'Brand', name: 'Roborock' },
      additionalProperty: [{ '@type': 'PropertyValue', name: 'Colour', value: 'White' }],
      offers: [
        {
          '@type': 'Offer',
          price: '519.00',
          priceCurrency: 'EUR',
          availability: 'https://schema.org/InStock',
          priceValidUntil: '2020-01-31',
        },
        {
          '@type': 'Offer',
          price: '529.00',
          priceCurrency: 'EUR',
          availability: 'https://schema.org/OutOfStock',
        },
        { '@type': 'Offer', price: '535.00', priceCurrency: 'EUR' },
        {
          '@type': 'Offer',
          price: '539.00',
          priceCurrency: 'EUR',
          availability: 'https://schema.org/InStock',
          shippingDetails: {
            '@type': 'OfferShippingDetails',
            shippingRate: { '@type': 'MonetaryAmount', value: 0, currency: 'EUR' },
            shippingDestination: { '@type': 'DefinedRegion', addressCountry: 'FR' },
          },
        },
        {
          '@type': 'Offer',
          price: '579.00',
          priceCurrency: 'EUR',
          availability: 'https://schema.org/InStock',
          priceValidUntil: '2099-12-31',
          seller: { '@type': 'Organization', name: 'Hogar Plus' },
          shippingDetails: SHIPS_TO_SPAIN(5.95),
        },
      ],
    },
  ],
});

/** Another model, white and under the limit: not a match. */
export const SAROS_PRO_PAGE = page({
  '@context': 'https://schema.org',
  '@type': 'Product',
  name: 'Roborock Saros 10R Pro',
  color: 'White',
  offers: {
    '@type': 'Offer',
    price: '499.00',
    priceCurrency: 'EUR',
    availability: 'https://schema.org/InStock',
  },
});

/** A page that only says, in its text, what it sells: no structured data. */
export const TEXT_ONLY_PAGE =
  '<!doctype html><html><body>Roborock Saros 10R blanco, ahora 449 €</body></html>';

const WHITE_IN_STOCK = (price: number | string, more: Record<string, unknown> = {}) => ({
  '@type': 'Offer',
  price,
  priceCurrency: 'EUR',
  availability: 'https://schema.org/InStock',
  ...more,
});

/**
 * What an exact-model check must refuse although every listing is white,
 * in stock and under 549 €: accessories and bundles naming the model, a
 * "+" model, a variant named "Pro" in a group whose model field is the one
 * asked for, a refurbished offer, a struck-through price and a lower
 * bound read as the price, and a free rate that is only the Canaries'.
 */
export const TRAPS_PAGE = page(
  { '@type': 'Product', name: 'Funda para Saros 10R', color: 'Blanco', offers: WHITE_IN_STOCK(19) },
  {
    '@type': 'Product',
    name: 'Batería compatible con Roborock Saros 10R',
    color: 'Blanco',
    offers: WHITE_IN_STOCK(29),
  },
  {
    '@type': 'Product',
    name: 'Saros 10R Combo con estación',
    color: 'Blanco',
    offers: WHITE_IN_STOCK(399),
  },
  { '@type': 'Product', name: 'Roborock Saros 10R+', color: 'Blanco', offers: WHITE_IN_STOCK(459) },
  {
    '@type': 'ProductGroup',
    name: 'Roborock Saros 10R',
    model: 'Saros 10R',
    hasVariant: [
      {
        '@type': 'Product',
        name: 'Roborock Saros 10R Pro Blanco',
        color: 'Blanco',
        offers: WHITE_IN_STOCK(499),
      },
    ],
  },
  {
    '@type': 'Product',
    name: 'Robot aspirador Roborock Saros 10R',
    sku: 'S10R-WHT-RF',
    color: 'Blanco',
    offers: [
      WHITE_IN_STOCK(500, { itemCondition: 'https://schema.org/RefurbishedCondition' }),
      {
        '@type': 'Offer',
        priceCurrency: 'EUR',
        availability: 'https://schema.org/InStock',
        priceSpecification: [
          {
            '@type': 'UnitPriceSpecification',
            price: 449,
            priceCurrency: 'EUR',
            priceType: 'https://schema.org/StrikethroughPrice',
          },
          { '@type': 'UnitPriceSpecification', price: 589, priceCurrency: 'EUR' },
        ],
      },
      {
        '@type': 'Offer',
        lowPrice: '439',
        priceCurrency: 'EUR',
        availability: 'https://schema.org/InStock',
      },
      WHITE_IN_STOCK(529, {
        itemCondition: 'https://schema.org/NewCondition',
        shippingDetails: [
          {
            '@type': 'OfferShippingDetails',
            shippingRate: { '@type': 'MonetaryAmount', value: 0, currency: 'EUR' },
            shippingDestination: {
              '@type': 'DefinedRegion',
              addressCountry: 'ES',
              addressRegion: 'ES-CN',
            },
          },
          {
            '@type': 'OfferShippingDetails',
            shippingRate: { '@type': 'MonetaryAmount', value: 30, currency: 'EUR' },
            shippingDestination: { '@type': 'DefinedRegion', addressCountry: 'ES' },
          },
        ],
      }),
    ],
  },
);
