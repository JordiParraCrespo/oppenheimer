import { emptyScope } from '@oppenheimer/backend-authz';
import { type Clock, FakeClock, Time } from '@oppenheimer/backend-core';
import { cpuMillisOf } from '../../../../../__tests__/cpu-time.spec-support';
import { CALL_CLOCK } from '../../../../__tests__/call-clock.spec-support';
import type { BotToolContext } from '../../../../application/tools/bot-tool.factory';
import { NO_PERMISSIONS } from '../../../../domain/approvals/bot-tool-permission.policy';
import { causeOf } from '../../../../domain/messages/bot-step-cause.policy';
import {
  STEP_OUTCOME_DATA_KEY,
  stepOutcomeOfData,
} from '../../../../domain/messages/bot-step-outcome.policy';
import { promptText } from '../../../../domain/tools/bot-prompt-text.policy';
import { BotTurnBudget } from '../../../../domain/turns/bot-turn-budget.policy';
import {
  ENDED_PAGE,
  GALAXY_PAGE,
  HOSTILE_PAGE,
  PLAN_PAGE,
  POLO_PAGE,
  SAROS_GROUP_PAGE,
  SAROS_PRO_PAGE,
  TERMS_PAGE,
  TEXT_ONLY_PAGE,
  TRAPS_PAGE,
  VALIDITY_PAGE,
  WHITE_OFFERS_PAGE,
} from '../../__tests__/product-pages.spec-support';
import { productListingsOf } from '../../domain/bot-product-listing.factory';
import { plainMiss } from '../../domain/web-reason.policy';
import { structuredDataOf } from '../../infrastructure/product-structured-data.util';
import type { WebPagePort, WebPageResult } from '../../infrastructure/web-page.port';
import { BotProductToolsFactory } from '../bot-product-tools.factory';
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
  'https://moviles.example/galaxy-s24': GALAXY_PAGE,
  'https://moviles.example/validity': VALIDITY_PAGE,
  'https://moda.example/polo': POLO_PAGE,
  'https://club.example/saros-10r': TERMS_PAGE,
  'https://plan.example/galaxy-s24': PLAN_PAGE,
  'https://ended.example/galaxy-s24': ENDED_PAGE,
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
  clock: CALL_CLOCK,
  credentialScopes: null,
  approvals: { request: vi.fn() },
});

function setup(clock: Clock = CALL_CLOCK) {
  const web = {
    fetch: vi.fn<WebPagePort['fetch']>(async (url): Promise<WebPageResult> => {
      const html = PAGES[url];
      if (!html)
        return { kind: 'failed', ...plainMiss(causeOf('addressAnswered', { status: '404' })) };
      return {
        kind: 'page',
        page: {
          url,
          status: 200,
          contentType: 'text/html',
          title: 'Tienda',
          text: 'Comprar',
          format: 'html',
          headings: [],
          structuredData: structuredDataOf(html),
          truncated: false,
        },
      };
    }),
    fetchImage: vi.fn<WebPagePort['fetchImage']>(),
  };
  const [lookup] = new BotProductToolsFactory(web, clock).definitions();
  const run = async (input: Record<string, unknown>, turn = context()) =>
    (await lookup.bind(turn).run(input, { signal: new AbortController().signal })).content;
  return { web, run, lookup };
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
    expect(content).toMatch(/^Refused: product_lookup covers Spain \(ES\) so far, not FR\./);
    expect(content).toContain('unverified');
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
    const forIt =
      'something sold for or with the Roborock Saros 10R (an accessory, a part or a bundle), not the product itself.';
    for (const name of [
      'Funda para Saros 10R',
      'Batería compatible con Roborock Saros 10R',
      'Saros 10R Combo con estación',
    ]) {
      expect(content).toContain(`${name}: ${forIt}`);
    }
    for (const name of ['Roborock Saros 10R+', 'Roborock Saros 10R Pro Blanco']) {
      expect(content).toContain(`${name}: not the model Roborock Saros 10R.`);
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

  it('reads identity from the listing’s own fields: a silent name does not refuse, a group never outvotes its variant, and a name saying refurbished is not new', async () => {
    const { run } = setup();
    const content = await run({
      model: 'Galaxy S24',
      variant: {},
      country: 'ES',
      maxPrice: 300,
      urls: ['https://moviles.example/galaxy-s24'],
    });
    for (const name of [
      'Carcasa Galaxy S24 transparente',
      'Protector de pantalla Galaxy S24',
      'Cristal templado Galaxy S24',
      'Galaxy S24 Fundas silicona',
      'Spigen Liquid Air for Samsung Galaxy S24',
      'Compatible con Samsung Galaxy S24',
      'OtterBox Commuter para Samsung Galaxy S24',
    ]) {
      expect(content).toContain(
        `${name}: something sold for or with the Galaxy S24 (an accessory, a part or a bundle), not the product itself.`,
      );
    }
    for (const name of ['Galaxy S24 Reacondicionado', 'Galaxy S24 (Renewed)']) {
      expect(content).toContain(`${name}: its name says it is used or refurbished, not new.`);
    }
    expect(content).toContain('Samsung Galaxy S24 Edge: not the model Galaxy S24.');
    expect(content).toContain('Galaxy S24 Ultra: not the model Galaxy S24.');
    expect(content).toContain(
      'Móvil Samsung negro: the listing does not state that it is the Galaxy S24, so it cannot be verified as that model.',
    );
    expect(content).toContain(
      'Galaxy S24: not new (UsedCondition): a used or refurbished offer is not the product asked for.',
    );
    expect(content.split('\n')[0]).toBe(
      '6 verified offers for Galaxy S24 (any variant) in Spain at or below 300.00 EUR item price.',
    );
    expect(content).toContain(
      '- 199.00 EUR item price at moviles.example (seller: not stated), InStock, condition not stated; delivered total 199.00 EUR with 0.00 EUR shipping as stated.',
    );
    expect(content).toContain(
      '- 249.00 EUR item price at moviles.example (seller: not stated), InStock, condition not stated; delivered total 249.00 EUR with 0.00 EUR shipping as stated.',
    );
    expect(content).toContain(
      '- 279.00 EUR item price at moviles.example (seller: not stated), InStock, condition not stated; shipping not stated',
    );
    expect(content).toContain(
      '- 229.00 EUR item price at moviles.example (seller: not stated), InStock, Nuevo;',
    );
    expect(content).toContain('- 239.00 EUR item price at moviles.example');
    // A short variant name under the group's: only one that says its options is the group's model.
    expect(content).toContain('- 262.00 EUR item price at moviles.example');
    for (const name of ['S24 Ultra', 'Galaxy S23 128GB Negro', 'Funda Negro']) {
      expect(content).toMatch(
        new RegExp(`${name}: (the listing does not state|something sold|not the model)`),
      );
    }
    for (const price of ['259.00', '260.00', '261.00']) {
      expect(content).not.toContain(`- ${price} EUR item price`);
    }
  });

  it('holds a date-only price validity to the end of that day in Spain, never later, and refuses a date not on the calendar', async () => {
    const { run } = setup(new FakeClock(Time.fromDate(new Date('2026-11-29T22:30:00Z'))));
    const content = await run({
      model: 'Galaxy S24',
      variant: {},
      country: 'ES',
      urls: ['https://moviles.example/validity'],
    });
    expect(content).toContain('Galaxy S24: stale: its price was valid until 2026-11-29.');
    expect(content).toContain('Galaxy S24: stale: its price was valid until 2026-02-30.');
    expect(content).toContain('- 219.00 EUR item price');
  });

  it('takes a size after the model for the variant it is, and a brand written as text', async () => {
    const { run } = setup();
    const content = await run({
      model: 'Lacoste L.12.12',
      variant: { color: 'white', talla: 'XL' },
      country: 'ES',
      urls: ['https://moda.example/polo'],
    });
    expect(content.split('\n')[0]).toBe(
      '1 verified offers for Lacoste L.12.12 (color white, size XL) in Spain.',
    );
    expect(content).toContain('- 95.00 EUR item price at moda.example');
  });

  it('refuses a members’ price, an offer for another region and a price specification past its date', async () => {
    const { run } = setup();
    const content = await run({
      ...WHITE,
      maxPrice: 549,
      urls: ['https://club.example/saros-10r'],
    });
    expect(content).toContain(
      "Roborock Saros 10R: a members' price (a loyalty or subscription tier), not one anyone can buy at.",
    );
    expect(content.match(/the offer states it does not hold in Spain\./g)).toHaveLength(2);
    expect(content).toContain('Roborock Saros 10R: stale: its price was valid until 2020-01-01.');
    expect(content).toContain('- 509.00 EUR item price at club.example');
    for (const price of ['469.00', '479.00', '489.00', '499.00']) {
      expect(content).not.toContain(`- ${price} EUR item price`);
    }
  });

  it('reads a hostile page’s script tags in linear time, every web_fetch running it', () => {
    const page = `${HOSTILE_PAGE}<script type="application/ld+json">{"@type":"Product"}</script>`;
    let blocks: ReturnType<typeof structuredDataOf> = [];
    const millis = cpuMillisOf(() => {
      blocks = structuredDataOf(page);
    });
    expect(millis).toBeLessThan(500);
    expect(page.length).toBeGreaterThan(1_500_000);
    // As a browser reads it: one script, open until the first </script>, which is not JSON.
    expect(blocks).toHaveLength(1);
    expect(productListingsOf(blocks)).toEqual([]);
  });

  it('never takes a plan’s monthly payment for the item’s price, and holds every start date an offer states', async () => {
    const { run } = setup();
    const content = await run({
      model: 'Galaxy S24',
      variant: {},
      country: 'ES',
      maxPrice: 549,
      urls: ['https://plan.example/galaxy-s24'],
    });
    expect(content).toContain(
      "Samsung Galaxy S24: a payment in a plan or a subscription (a price per month or with a billing term), not the item's price.",
    );
    expect(content).toContain('Samsung Galaxy S24: its price only holds from 2099-01-01.');
    expect(content.split('\n')[0]).toBe(
      'No verified offer for Galaxy S24 (any variant) in Spain at or below 549.00 EUR. The cheapest verified one is 649.00 EUR at plan.example. Say that no offer meets the limit.',
    );
  });

  it('refuses an offer past its own end date, and never takes a members’ shipping rate for anyone’s', async () => {
    const { run } = setup();
    const content = await run({
      model: 'Galaxy S24',
      variant: {},
      country: 'ES',
      urls: ['https://ended.example/galaxy-s24'],
    });
    expect(content).toContain('Samsung Galaxy S24: stale: its price was valid until 2020-01-01.');
    expect(content).toContain(
      '- 499.00 EUR item price at ended.example (seller: not stated), InStock, condition not stated; delivered total 519.00 EUR with 20.00 EUR shipping as stated.',
    );
    expect(content).not.toContain('- 489.00 EUR item price');
    expect(content).toContain(
      "Samsung Galaxy S24: a payment in a plan or a subscription (a price per month or with a billing term), not the item's price.",
    );
  });

  // What breaks this: a lookup that read no page drawn in the chat as one that looked.
  it.each([
    ['FR', ['https://tienda.example/saros-10r'], 'Prices in FR are not covered'],
    ['ES', ['https://gone.example/a'], 'The address answered 404.'],
    [
      'ES',
      ['https://gone.example/a', 'https://gone.example/b'],
      'None of the 2 pages was read: The address answered 404.',
    ],
    ['ES', ['https://blog.example/ofertas'], undefined],
    ['ES', ['https://gone.example/a', 'https://tienda.example/saros-10r'], undefined],
  ])('says for the chat what a lookup in %s of %j came to', async (country, urls, reason) => {
    const { lookup } = setup();
    const { data } = await lookup
      .bind(context())
      .run({ ...WHITE, country, urls }, { signal: new AbortController().signal });
    expect(stepOutcomeOfData(data?.[STEP_OUTCOME_DATA_KEY])?.reason).toBe(reason);
  });

  it('names the page that answered with an error, for the bot and for the chat', async () => {
    const { web, lookup } = setup();
    const url = 'https://tienda.example/saros-10r';
    const read = await web.fetch(url, new AbortController().signal);
    if (read.kind !== 'page') throw new Error('the page is served');
    web.fetch.mockResolvedValueOnce({ kind: 'page', page: { ...read.page, status: 503 } });
    const { content, data } = await lookup
      .bind(context())
      .run({ ...WHITE, urls: [url] }, { signal: new AbortController().signal });
    expect(content).toContain(`- ${url}: the page answered 503.`);
    expect(stepOutcomeOfData(data?.[STEP_OUTCOME_DATA_KEY])?.reason).toBe('The page answered 503.');
  });

  it('gives the bot what to do about a page it cannot read, and the person only why', async () => {
    const { web, lookup } = setup();
    const reason = promptText('web/tools.page-reason', { contentType: 'application/pdf' });
    web.fetch.mockResolvedValueOnce({
      kind: 'refused',
      reason,
      cause: causeOf('pageNotText', { type: 'application/pdf' }),
    });
    const { content, data } = await lookup
      .bind(context())
      .run(
        { ...WHITE, urls: ['https://a.example/x.pdf'] },
        { signal: new AbortController().signal },
      );
    expect(content).toContain(`https://a.example/x.pdf: refused: ${reason}`);
    expect(stepOutcomeOfData(data?.[STEP_OUTCOME_DATA_KEY])?.reason).toBe(
      'Not a text page (application/pdf); it was not read.',
    );
  });

  // What breaks this: the words the bot is given ("Tell the person…") shown to
  // the person, or one page's reason given for pages that failed for another.
  it.each([
    [0, ['https://gone.example/a'], `Over the ${WEB_FETCHES_PER_TURN} pages one turn may open`],
    [1, ['https://gone.example/a', 'https://gone.example/b'], 'None of the 2 pages was read'],
  ])(
    'says for the chat what stopped a lookup with %i pages left to open',
    async (left, urls, reason) => {
      const { lookup } = setup();
      const budget = new BotTurnBudget();
      for (let i = left; i < WEB_FETCHES_PER_TURN; i++)
        budget.take('web_fetch', WEB_FETCHES_PER_TURN);
      const { data } = await lookup
        .bind(context(budget))
        .run({ ...WHITE, urls }, { signal: new AbortController().signal });
      expect(stepOutcomeOfData(data?.[STEP_OUTCOME_DATA_KEY])?.reason).toBe(reason);
    },
  );
});
