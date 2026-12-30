import {
  lookupAnswer,
  marketOf,
  type ProductListing,
  type ProductQuery,
  verifyPage,
} from '../domain/web/bot-product-lookup.policy';

const page = { url: 'https://tienda.example/x', retailer: 'tienda.example' };
const now = new Date('2026-12-04T10:00:00Z');

/** The answer over one page selling the product at `price`, shipped to Spain for `rate`. */
function answer(price: number, rate: number, maxPrice?: number): string {
  const market = marketOf('ES');
  if (!market) throw new Error('Spain is a market');
  const query: ProductQuery = { model: 'Saros 10R', variant: {}, market, maxPrice };
  const listing = {
    name: 'Saros 10R',
    ownName: 'Saros 10R',
    groupName: null,
    brand: null,
    model: 'Saros 10R',
    mpn: null,
    groupModel: null,
    sku: null,
    gtin: null,
    attributes: {},
    url: null,
    pricing: 'variant',
    offers: [
      {
        price,
        currency: 'EUR',
        availability: 'InStock',
        seller: null,
        priceValidUntil: null,
        priceValidThrough: null,
        offerValidThrough: null,
        priceValidFrom: [],
        billing: null,
        membersOnly: false,
        eligibleRegions: null,
        ineligibleRegions: [],
        condition: null,
        shipping: [
          { destinations: [], rate, currency: 'EUR', doesNotShip: false, membersOnly: false },
        ],
        url: null,
      },
    ],
  } satisfies ProductListing;
  const verdict = verifyPage(query, [listing], page, now);
  const { summary, details } = lookupAnswer(query, [{ url: page.url, verdict }], () => 'now');
  return `${summary}\n${details}`;
}

describe('product_lookup, the money it states', () => {
  it('writes a price, its shipping and their total to the cent', () => {
    const said = answer(549, 4.99, 549);
    expect(said).toContain('549.00 EUR');
    expect(said).toContain('553.99 EUR');
    expect(said).toContain('4.99 EUR');
  });

  // Regression: 8.575 is a double just under itself, so `toFixed(2)` said 8.57.
  it('rounds the price the page printed, a half cent up', () => {
    const said = answer(8.575, 0);
    expect(said).toContain('8.58 EUR');
    expect(said).not.toContain('8.57 EUR');
  });
});
