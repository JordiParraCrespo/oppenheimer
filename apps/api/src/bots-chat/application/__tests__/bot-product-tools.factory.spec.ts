import { emptyScope } from '@oppenheimer/backend-authz';
import {
  SAROS_GROUP_PAGE,
  SAROS_PRO_PAGE,
  TEXT_ONLY_PAGE,
  TRAPS_PAGE,
  WHITE_OFFERS_PAGE,
} from '../../__tests__/product-pages.spec-support';
import { BotProductOfferMapper } from '../../bot-product-offer.mapper';
import { NO_PERMISSIONS } from '../../domain/bot-tool-permission.policy';
import { BotTurnBudget } from '../../domain/bot-turn-budget.policy';
import type { WebPagePort, WebPageResult } from '../../infrastructure/web-page.port';
import { BotProductToolsFactory } from '../bot-product-tools.factory';
import type { BotToolContext } from '../bot-tool.factory';
import { WEB_FETCHES_PER_TURN } from '../bot-web-tools.factory';

/**
 * `product_lookup` as the model reads it, over retailer pages given as their
 * HTML (the JSON-LD read out the way the page adapter reads it): an offer is
 * verified only for the exact model and variant the page states, with its
 * own price, currency and stock; a family's price, a stale or out-of-stock
 * offer and one whose stock is not stated are left out with why; the limit
 * is on the item price and the delivered total is said apart, unknown when
 * shipping is not stated. Which addresses may be fetched is the adapter's
 * spec.
 */
const PAGES: Record<string, string> = {
  'https://tienda.example/saros-10r': SAROS_GROUP_PAGE,
  'https://www.hogar.example/saros-10r-blanco': WHITE_OFFERS_PAGE,
  'https://outlet.example/saros-10r-pro': SAROS_PRO_PAGE,
  'https://blog.example/ofertas': TEXT_ONLY_PAGE,
  'https://bazar.example/saros-10r': TRAPS_PAGE,
};

const context = (budget = new BotTurnBudget()): BotToolContext => ({
  owner: emptyScope('owner-1', 'org-1'),
  organizationId: 'org-1',
  botId: 'bot-1',
  conversationId: 'bot-1',
  turnId: 'turn-1',
  homeHostId: null,
  timeZone: 'Europe/Madrid',
  permission: 'auto',
  permissions: NO_PERMISSIONS,
  budget,
  credentialScopes: null,
  approvals: { request: vi.fn() },
});

function setup() {
  const web = {
    fetch: vi.fn<WebPagePort['fetch']>(async (url): Promise<WebPageResult> => {
      const html = PAGES[url];
      if (!html) return { kind: 'failed', reason: 'The address answered 404.' };
      return {
        kind: 'page',
        page: {
          url,
          status: 200,
          contentType: 'text/html',
          title: 'Tienda',
          text: 'Comprar',
          structuredData: BotProductOfferMapper.structuredDataOf(html),
          truncated: false,
        },
      };
    }),
    fetchImage: vi.fn<WebPagePort['fetchImage']>(),
  };
  const [lookup] = new BotProductToolsFactory(web).definitions();
  const run = async (input: Record<string, unknown>, turn = context()) =>
    (await lookup.bind(turn).run(input, { signal: new AbortController().signal })).content;
  return { web, run };
}

const WHITE = { model: 'Roborock Saros 10R', variant: { color: 'white' }, country: 'ES' };

describe('BotProductToolsFactory', () => {
  it('does not take a black listing at the limit for a white one, and says no white offer meets it', async () => {
    const { run } = setup();
    const content = await run({
      ...WHITE,
      maxPrice: 549,
      urls: ['https://tienda.example/saros-10r', 'https://outlet.example/saros-10r-pro'],
    });
    expect(content.split('\n')[0]).toBe(
      'No verified offer for Roborock Saros 10R (color white) in Spain at or below 549.00 EUR. ' +
        'The cheapest verified one is 599.00 EUR at tienda.example. Say that no offer meets the limit.',
    );
    expect(content).toContain(
      'Roborock Saros 10R Negro: another variant: color is Negro, not white.',
    );
    expect(content).toContain('Roborock Saros 10R Pro: not the model Roborock Saros 10R.');
    expect(content).not.toMatch(/549\.00 EUR item price/);
  });

  it('reads the price and seller of the variant asked for, not of the one beside it', async () => {
    const { run } = setup();
    const white = await run({ ...WHITE, urls: ['https://tienda.example/saros-10r'] });
    expect(white).toContain(
      '- 599.00 EUR item price at tienda.example (seller: TecnoMarket), InStock, condition not stated; ' +
        'shipping not stated, so the delivered total is unknown. ' +
        'https://tienda.example/saros-10r?color=blanco (SKU S10R-WHT, checked',
    );
    const black = await run({
      ...WHITE,
      variant: { colour: 'Negro' },
      maxPrice: 549,
      urls: ['https://tienda.example/saros-10r'],
    });
    expect(black.split('\n')[0]).toBe(
      '1 verified offers for Roborock Saros 10R (color Negro) in Spain at or below 549.00 EUR item price.',
    );
    expect(black).toContain(
      '- 549.00 EUR item price at tienda.example (seller: Tienda), InStock, condition not stated; ' +
        'delivered total 553.99 EUR with 4.99 EUR shipping as stated.',
    );
    expect(black).toContain('GTIN 6970995789012');
  });

  it('never verifies the product family’s price range as an offer', async () => {
    const { run } = setup();
    const content = await run({ ...WHITE, urls: ['https://tienda.example/saros-10r'] });
    expect(content).toContain(
      'Roborock Saros 10R: a price for the whole product family, not for this variant.',
    );
  });

  it('leaves out stale, out-of-stock, unstated-stock and not-shipped offers, and keeps the one that holds', async () => {
    const { run } = setup();
    const content = await run({
      ...WHITE,
      urls: ['https://www.hogar.example/saros-10r-blanco'],
    });
    const [summary] = content.split('\n');
    expect(summary).toBe('1 verified offers for Roborock Saros 10R (color white) in Spain.');
    expect(content).toContain('Saros 10R: stale: its price was valid until 2020-01-31.');
    expect(content).toContain('Saros 10R: not in stock (OutOfStock).');
    expect(content).toContain(
      'Saros 10R: the offer does not state its stock, and stock is never assumed.',
    );
    expect(content).toContain('Saros 10R: the page states no shipping to Spain.');
    expect(content).toContain(
      '- 579.00 EUR item price at hogar.example (seller: Hogar Plus), InStock, condition not stated; ' +
        'delivered total 584.95 EUR with 5.95 EUR shipping as stated.',
    );
    for (const price of ['519.00', '529.00', '535.00', '539.00']) {
      expect(content).not.toContain(`- ${price} EUR item price`);
    }
  });

  it('verifies nothing from a page that only says a price in its text', async () => {
    const { run } = setup();
    const content = await run({ ...WHITE, maxPrice: 549, urls: ['https://blog.example/ofertas'] });
    expect(content.split('\n')[0]).toBe(
      'No verified offer for Roborock Saros 10R (color white) in Spain on the pages read. ' +
        'Say so; do not quote an unverified price as an offer.',
    );
    expect(content).toContain(
      'https://blog.example/ofertas: the page states no product structured data',
    );
  });

  it('refuses a market it does not cover yet, and fetches nothing', async () => {
    const { run, web } = setup();
    const content = await run({
      ...WHITE,
      country: 'FR',
      urls: ['https://tienda.example/saros-10r'],
    });
    expect(content).toBe(
      'Refused: product_lookup covers Spain (ES) so far, not FR. Say so rather than guess at offers there.',
    );
    expect(web.fetch).not.toHaveBeenCalled();
  });

  it('spends the turn’s page fetches, and reads no page past them', async () => {
    const { run, web } = setup();
    const budget = new BotTurnBudget();
    for (let i = 0; i < WEB_FETCHES_PER_TURN - 1; i++)
      budget.take('web_fetch', WEB_FETCHES_PER_TURN);
    const content = await run(
      {
        ...WHITE,
        urls: ['https://tienda.example/saros-10r', 'https://www.hogar.example/saros-10r-blanco'],
      },
      context(budget),
    );
    expect(web.fetch).toHaveBeenCalledTimes(1);
    expect(content).toContain(
      `https://www.hogar.example/saros-10r-blanco: this turn has already fetched ${WEB_FETCHES_PER_TURN} pages, the limit; not read.`,
    );
  });

  it('refuses accessories, bundles, a "+" or "Pro" variant, a refurbished offer, a struck-through or lower-bound price and a regional free rate', async () => {
    const { run } = setup();
    const content = await run({
      ...WHITE,
      maxPrice: 549,
      urls: ['https://bazar.example/saros-10r'],
    });
    const other = 'not the model Roborock Saros 10R.';
    for (const name of [
      'Funda para Saros 10R',
      'Batería compatible con Roborock Saros 10R',
      'Saros 10R Combo con estación',
      'Roborock Saros 10R+',
      'Roborock Saros 10R Pro Blanco',
    ]) {
      expect(content).toContain(`${name}: ${other}`);
    }
    expect(content).toContain(
      'Robot aspirador Roborock Saros 10R: not new (RefurbishedCondition): a used or refurbished offer is not the product asked for.',
    );
    expect(content).toContain('Robot aspirador Roborock Saros 10R: the offer states no price.');
    expect(content).toContain(
      '- 529.00 EUR item price at bazar.example (seller: not stated), InStock, NewCondition; ' +
        'delivered total 559.00 EUR with 30.00 EUR shipping as stated.',
    );
    expect(content).toContain(
      '- 589.00 EUR item price at bazar.example (seller: not stated), InStock, condition not stated;',
    );
    for (const price of [
      '19.00',
      '29.00',
      '399.00',
      '439.00',
      '449.00',
      '459.00',
      '499.00',
      '500.00',
    ]) {
      expect(content).not.toContain(`- ${price} EUR item price`);
    }
    expect(content.split('\n')[0]).toBe(
      '1 verified offers for Roborock Saros 10R (color white) in Spain at or below 549.00 EUR item price.',
    );
  });
});
