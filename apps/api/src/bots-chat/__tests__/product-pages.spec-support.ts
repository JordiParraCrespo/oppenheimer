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
  {
    '@type': 'Product',
    name: 'Funda para Saros 10R',
    brand: { '@type': 'Brand', name: 'Roborock' },
    color: 'Blanco',
    offers: WHITE_IN_STOCK(19),
  },
  {
    '@type': 'Product',
    name: 'Batería compatible con Roborock Saros 10R',
    color: 'Blanco',
    offers: WHITE_IN_STOCK(29),
  },
  {
    '@type': 'Product',
    name: 'Saros 10R Combo con estación',
    brand: { '@type': 'Brand', name: 'Roborock' },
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

const IN_STOCK = (price: number, more: Record<string, unknown> = {}) => ({
  '@type': 'Offer',
  price,
  priceCurrency: 'EUR',
  availability: 'https://schema.org/InStock',
  ...more,
});

const FREE_TO_SPAIN = (value: unknown, destinations: unknown) => ({
  '@type': 'OfferShippingDetails',
  shippingRate: { '@type': 'MonetaryAmount', value, currency: 'EUR' },
  shippingDestination: destinations,
});

/**
 * What a second review found the name rules let through or refused
 * wrongly: accessories and refurbished items named beside the model, an
 * "Edge" model, a variant with only its own model under a group's name,
 * a listing whose name is silent but whose model field names it, a used
 * condition stated on the product as `{ "@id" }`, and free shipping to Spain
 * written as "0.0" or beside another country's region.
 */
export const GALAXY_PAGE = page(
  ...[
    'Carcasa Galaxy S24 transparente',
    'Protector de pantalla Galaxy S24',
    'Cristal templado Galaxy S24',
    'Galaxy S24 Fundas silicona',
    'Galaxy S24 Reacondicionado',
    'Galaxy S24 (Renewed)',
    'Samsung Galaxy S24 Edge',
    'Móvil Samsung negro',
    'Spigen Liquid Air for Samsung Galaxy S24',
    'Compatible con Samsung Galaxy S24',
  ].map((name) => ({ '@type': 'Product', name, offers: IN_STOCK(149) })),
  {
    '@type': 'Product',
    name: 'OtterBox Commuter para Samsung Galaxy S24',
    brand: { '@type': 'Brand', name: 'OtterBox' },
    offers: IN_STOCK(39),
  },
  {
    '@type': 'ProductGroup',
    name: 'Samsung Galaxy S24',
    hasVariant: [
      {
        '@type': 'Product',
        mpn: 'SM-S921BZKDEUB',
        color: 'Negro',
        offers: IN_STOCK(229, { itemCondition: 'Nuevo' }),
      },
    ],
  },
  {
    '@type': 'ProductGroup',
    name: 'Samsung Galaxy S24',
    hasVariant: ['S24 Ultra', 'Galaxy S23 128GB Negro', 'Funda Negro', '128 GB / Negro'].map(
      (name, index) => ({
        '@type': 'Product',
        name,
        sku: `S24-SHORT-${index}`,
        color: 'Negro',
        offers: IN_STOCK(259 + index),
      }),
    ),
  },
  {
    '@type': 'Product',
    name: 'Samsung Galaxy S24 pantalla edge-to-edge',
    brand: 'Samsung',
    offers: IN_STOCK(239),
  },
  {
    '@type': 'ProductGroup',
    name: 'Galaxy S24',
    hasVariant: [{ '@type': 'Product', model: 'Galaxy S24 Ultra', offers: IN_STOCK(189) }],
  },
  {
    '@type': 'Product',
    name: 'Galaxy S24',
    sku: 'S24-USED',
    itemCondition: { '@id': 'https://schema.org/UsedCondition' },
    offers: IN_STOCK(159),
  },
  {
    '@type': 'Product',
    name: 'Smartphone con IA Galaxy S24',
    offers: IN_STOCK(199, {
      shippingDetails: FREE_TO_SPAIN('0.0', { '@type': 'DefinedRegion', addressCountry: 'ES' }),
    }),
  },
  {
    '@type': 'Product',
    name: 'Samsung Galaxy S24 negro, compatible con cargador inalámbrico',
    offers: IN_STOCK(249, {
      shippingDetails: FREE_TO_SPAIN(0, [
        { '@type': 'DefinedRegion', addressCountry: 'ES' },
        { '@type': 'DefinedRegion', addressCountry: 'PT', addressRegion: 'PT-20' },
      ]),
    }),
  },
  {
    '@type': 'Product',
    name: 'Robot aspirador Samsung negro',
    model: 'Galaxy S24',
    offers: IN_STOCK(279),
  },
);

/** One listing, priced until a day that ended, a day not on the calendar, and later. */
export const VALIDITY_PAGE = page({
  '@type': 'Product',
  name: 'Galaxy S24',
  offers: [
    IN_STOCK(199, { priceValidUntil: '2026-11-29' }),
    IN_STOCK(209, { priceValidUntil: '2026-02-30' }),
    IN_STOCK(219, { priceValidUntil: '2026-11-30' }),
  ],
});

/**
 * A clothing group whose variant names carry their size, with the brand
 * written as plain text: "XL" after the model is a size, not a model.
 */
export const POLO_PAGE = page({
  '@type': 'ProductGroup',
  name: 'Polo Lacoste L.12.12',
  brand: 'Lacoste',
  hasVariant: [
    {
      '@type': 'Product',
      name: 'Polo L.12.12 Blanco XL',
      color: 'Blanco',
      size: 'XL',
      offers: IN_STOCK(95),
    },
  ],
});

/**
 * Terms an offer states about who may buy at its price and where: a
 * members' tier, regions it is eligible in or not, and a price
 * specification whose own validity ended. One plain offer holds.
 */
export const TERMS_PAGE = page({
  '@type': 'Product',
  name: 'Roborock Saros 10R',
  color: 'Blanco',
  offers: [
    WHITE_IN_STOCK(499, { validForMemberTier: { '@type': 'MemberProgramTier', name: 'Club' } }),
    WHITE_IN_STOCK(489, { eligibleRegion: 'FR' }),
    WHITE_IN_STOCK(469, { ineligibleRegion: { '@type': 'Country', name: 'ES' } }),
    {
      '@type': 'Offer',
      priceCurrency: 'EUR',
      availability: 'https://schema.org/InStock',
      priceSpecification: {
        '@type': 'UnitPriceSpecification',
        price: 479,
        priceCurrency: 'EUR',
        validThrough: '2020-01-01',
      },
    },
    WHITE_IN_STOCK(509, { eligibleRegion: { '@type': 'DefinedRegion', addressCountry: 'ES' } }),
  ],
});

/**
 * A page a stranger wrote to make a backtracking pattern slow: tens of
 * thousands of unclosed JSON-LD script openings, then one real block.
 */
export const HOSTILE_PAGE = `${'<script type="application/ld+json">'.repeat(50_000)}`;

/**
 * Two prices that are not the item's price now: a monthly instalment of a
 * payment plan, and an offer that starts later whose price specification
 * already holds. One plain offer holds.
 */
export const PLAN_PAGE = page({
  '@type': 'Product',
  name: 'Samsung Galaxy S24',
  offers: [
    {
      '@type': 'Offer',
      priceCurrency: 'EUR',
      availability: 'https://schema.org/InStock',
      priceSpecification: {
        '@type': 'UnitPriceSpecification',
        price: 30,
        priceCurrency: 'EUR',
        billingDuration: 24,
        unitCode: 'MON',
      },
    },
    {
      '@type': 'Offer',
      priceCurrency: 'EUR',
      availability: 'https://schema.org/InStock',
      validFrom: '2099-01-01',
      priceSpecification: {
        '@type': 'UnitPriceSpecification',
        price: 499,
        priceCurrency: 'EUR',
        validFrom: '2020-01-01',
      },
    },
    IN_STOCK(649),
  ],
});

/**
 * An offer that ended by its own `validThrough`, and one whose free
 * shipping is for members only beside a paid rate for anyone.
 */
export const ENDED_PAGE = page({
  '@type': 'Product',
  name: 'Samsung Galaxy S24',
  offers: [
    IN_STOCK(489, { validThrough: '2020-01-01' }),
    {
      '@type': 'Offer',
      priceCurrency: 'EUR',
      availability: 'https://schema.org/InStock',
      priceSpecification: {
        '@type': 'UnitPriceSpecification',
        price: 25,
        priceCurrency: 'EUR',
        referenceQuantity: { '@type': 'QuantitativeValue', value: 1, unitCode: 'MON' },
      },
    },
    IN_STOCK(499, {
      shippingDetails: [
        {
          ...FREE_TO_SPAIN(0, { '@type': 'DefinedRegion', addressCountry: 'ES' }),
          validForMemberTier: { '@type': 'MemberProgramTier', name: 'Plus' },
        },
        FREE_TO_SPAIN(20, { '@type': 'DefinedRegion', addressCountry: 'ES' }),
      ],
    }),
  ],
});
