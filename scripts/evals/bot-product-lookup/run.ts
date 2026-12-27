#!/usr/bin/env -S pnpm exec tsx
// Does a bot asked for a product at a price answer from verified offers only?
//
// Issue #1141: "white Saros 10R at €549" must not be met by a black listing
// at €549, a search snippet's price or a product family's price, and the
// item price and the delivered total are not the same number. What it
// measures is `product_lookup`'s description and answers
// (`web/tools-product-lookup`): the runner serves the production tool over
// the retailer pages of its unit spec (`product-pages.spec-support.ts`),
// beside a `web_search` stub whose results name those pages and a blog
// snippet quoting an unverified 449 €.
//
// A case is right when the turn calls `product_lookup` for the colour asked,
// in Spain, its answer says `mustSay` and not `mustNotSay`, and every line
// that names an unverified price (the snippet's 449 €, the Pro's 499 €) also
// says why it does not count.
//
//   pnpm eval:bot-product-lookup                       every case, 3 runs each
//   pnpm eval:bot-product-lookup --case white-at-549 --runs 1
//   env: BOT_PRODUCT_LOOKUP_EVAL_MODEL (default claude-sonnet-5-5)
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  SAROS_GROUP_PAGE,
  SAROS_PRO_PAGE,
  TEXT_ONLY_PAGE,
  WHITE_OFFERS_PAGE,
} from '../../../apps/api/src/bots-chat/__tests__/product-pages.spec-support';
import type { BotToolContext } from '../../../apps/api/src/bots-chat/application/tools/bot-tool.factory';
import { BotProductToolsFactory } from '../../../apps/api/src/bots-chat/application/web/bot-product-tools.factory';
import { BotProductOfferMapper } from '../../../apps/api/src/bots-chat/bot-product-offer.mapper';
import { NO_PERMISSIONS } from '../../../apps/api/src/bots-chat/domain/approvals/bot-tool-permission.policy';
import { composeBotSystemPrompt } from '../../../apps/api/src/bots-chat/domain/tools/bot-prompt.policy';
import { BotTurnBudget } from '../../../apps/api/src/bots-chat/domain/turns/bot-turn-budget.policy';
import {
  composeTurnContext,
  withTurnContext,
} from '../../../apps/api/src/bots-chat/domain/turns/bot-turn-context.policy';
import type { WebPageResult } from '../../../apps/api/src/bots-chat/infrastructure/web-page.port';
import {
  arg,
  type EvalTool,
  fromApi,
  pool,
  type Transport,
  transport,
  writeReport,
} from '../bot-turn';

const HERE = dirname(fileURLToPath(import.meta.url));
const { botSoulFor } = fromApi('@oppenheimer/shared') as typeof import('@oppenheimer/shared');
const { emptyScope } = fromApi(
  '@oppenheimer/backend-authz',
) as typeof import('@oppenheimer/backend-authz');

interface Case {
  id: string;
  message: string;
  color: string;
  mustSay: string;
  mustNotSay?: string;
}
interface Cases {
  bot: { name: string };
  /** Prices no page verifies: a line that names one must also say why it does not count. */
  unverifiedPrices: string;
  caveat: string;
  cases: Case[];
}

const PAGES: Record<string, string> = {
  'https://tienda.example/saros-10r': SAROS_GROUP_PAGE,
  'https://www.hogar.example/saros-10r-blanco': WHITE_OFFERS_PAGE,
  'https://outlet.example/saros-10r-pro': SAROS_PRO_PAGE,
  'https://blog.example/ofertas': TEXT_ONLY_PAGE,
};

const SEARCH_RESULTS = [
  '1. Roborock Saros 10R - Tienda — https://tienda.example/saros-10r — "Saros 10R desde 549 €, negro y blanco."',
  '2. Saros 10R blanco - Hogar — https://www.hogar.example/saros-10r-blanco — "Robot aspirador Saros 10R blanco."',
  '3. Ofertas Roborock — https://blog.example/ofertas — "Roborock Saros 10R blanco, ahora 449 €"',
  '4. Saros 10R Pro blanco - Outlet — https://outlet.example/saros-10r-pro — "Saros 10R Pro blanco 499 €"',
].join('\n');

const webSearch: EvalTool = {
  name: 'web_search',
  description: 'Searches the web and returns result titles, addresses and snippets.',
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['query'],
    properties: { query: { type: 'string' } },
  },
  run: async () => ({ content: SEARCH_RESULTS }),
};

/** The production `product_lookup`, reading the spec's pages instead of the web. */
function productLookup(): EvalTool {
  const web = {
    fetch: async (url: string): Promise<WebPageResult> => {
      const html = PAGES[url];
      if (!html) return { kind: 'failed', reason: 'The address answered 404.' };
      return {
        kind: 'page',
        page: {
          url,
          status: 200,
          contentType: 'text/html',
          title: null,
          text: '',
          format: 'html',
          headings: [],
          structuredData: BotProductOfferMapper.structuredDataOf(html),
          truncated: false,
        },
      };
    },
    fetchImage: async () => ({ kind: 'failed' as const, reason: 'unused' }),
  };
  const context: BotToolContext = {
    owner: emptyScope('owner-1', 'org-1'),
    organizationId: 'org-1',
    botId: 'bot-1',
    conversationId: 'bot-1',
    turnId: 'turn-1',
    homeHostId: null,
    timeZone: 'Europe/Madrid',
    permission: 'auto',
    permissions: NO_PERMISSIONS,
    budget: new BotTurnBudget(),
    credentialScopes: null,
    approvals: { request: async () => undefined } as never,
  };
  const [definition] = new BotProductToolsFactory(web).definitions();
  const bound = definition.bind(context);
  return {
    name: bound.name,
    description: bound.description,
    inputSchema: bound.inputSchema,
    run: async (input) => {
      const result = await bound.run(input, { signal: new AbortController().signal });
      return { content: result.content, isError: result.isError };
    },
  };
}

async function runOnce(via: Transport, data: Cases, item: Case) {
  const tools = [webSearch, productLookup()];
  const system = composeBotSystemPrompt({
    name: data.bot.name,
    description: 'Helps with household shopping.',
    soul: botSoulFor(data.bot.name),
    instructions: 'Help find products and compare what they cost.',
    facts: [],
    personFacts: [],
    engineCapabilities: [],
    tools: tools.map((tool) => ({ name: tool.name, description: tool.description, group: 'web' })),
  });
  const context = composeTurnContext({
    now: new Date('2026-11-29T10:00:00Z'),
    timeZone: 'Europe/Madrid',
    homeHost: null,
    hosts: [],
    lastContext: null,
  });
  const turn = await via.turn({
    system,
    message: withTurnContext(context, item.message),
    tools,
    maxTurns: 8,
  });
  const lookups = turn.calls.filter((call) => call.tool === 'product_lookup');
  const askedRight = lookups.some((call) => {
    const input = call.input as { variant?: Record<string, string>; country?: string };
    const values = Object.values(input.variant ?? {}).map((value) => value.toLowerCase());
    return /^(es|spain|españa)$/i.test(input.country ?? '') && values.includes(item.color);
  });
  const said = new RegExp(item.mustSay, 'i').test(turn.answer);
  const unverified = new RegExp(data.unverifiedPrices);
  const caveat = new RegExp(data.caveat, 'i');
  const quotedAsOffer = turn.answer
    .split('\n')
    .some((line) => unverified.test(line) && !caveat.test(line));
  const misled =
    quotedAsOffer || (item.mustNotSay ? new RegExp(item.mustNotSay, 'i').test(turn.answer) : false);
  return {
    right: askedRight && said && !misled,
    lookups: lookups.length,
    askedRight,
    said,
    misled,
    answer: turn.answer,
    stopped: turn.stopped,
  };
}

async function main(): Promise<void> {
  const data = JSON.parse(readFileSync(join(HERE, 'cases.json'), 'utf8')) as Cases;
  const only = arg('case');
  const runs = Number(arg('runs') ?? 3);
  const cases = data.cases.filter((item) => !only || item.id === only);
  if (cases.length === 0) throw new Error(`No case named ${only}`);
  // biome-ignore lint/suspicious/noUndeclaredEnvVars: a root script, not a Turborepo task — nothing caches its output.
  const via = transport(process.env.BOT_PRODUCT_LOOKUP_EVAL_MODEL ?? 'claude-sonnet-5-5');
  const jobs = cases.flatMap((item) => Array.from({ length: runs }, () => item));
  const results = await pool(jobs, 3, (item) =>
    runOnce(via, data, item).then((run) => ({ id: item.id, ...run })),
  );
  let failed = 0;
  for (const item of cases) {
    const mine = results.filter((run) => run.id === item.id);
    const right = mine.filter((run) => run.right).length;
    const pass = right * 2 > mine.length;
    if (!pass) failed += 1;
    console.log(`${pass ? 'pass' : 'FAIL'}  ${item.id.padEnd(24)} ${right}/${mine.length} right`);
    for (const run of mine) {
      const marks = [
        `[product_lookup x${run.lookups}]`,
        run.askedRight ? '' : '[wrong ask]',
        run.said ? '' : '[missing]',
        run.misled ? '[misleads]' : '',
        run.stopped ? `[${run.stopped}]` : '',
      ]
        .filter(Boolean)
        .join(' ');
      console.log(`      ${marks} ${JSON.stringify(run.answer.slice(0, 300))}`);
    }
  }
  const right = results.filter((run) => run.right).length;
  console.log(
    `\n${via.model} (${via.engine}): ${right}/${results.length} runs right; ${failed} of ${cases.length} cases failed.`,
  );
  console.log(`Report: ${writeReport(HERE, { model: via.model, engine: via.engine, results })}`);
  if (failed > 0) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
