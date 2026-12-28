#!/usr/bin/env -S pnpm exec tsx
// Research answers that stand on the right page: a bot asked a factual
// question searches, opens the page responsible for the detail, finds the
// detail even when it sits past the start `web_fetch` shows, and cites it.
// The detail is in each case's long page, past where the URL-only fetch is
// cut, and a search snippet or a third party's page offers a wrong answer
// in its place.
//
// The bot is served the production `web_fetch` (its description, schema and
// answers, `BotWebToolsFactory`) over a fake `WebPagePort` that answers the
// case's synthetic pages, read through the production `readPage`; and a
// `web_search` stub that answers the case's results, snippets included. A
// judge model grades the answer against the case's truth; the citation is
// checked by the link: the answer must name the page that holds the detail.
//
// `--baseline` runs the tool as it was before `find` (no `find` in the
// schema, the old description, no "Researching on the web" section), so
// the two can be compared on the same cases: correctness, citations,
// latency and tokens.
//
//   pnpm eval:bot-web-research                       every case, 3 runs each
//   pnpm eval:bot-web-research --case bib-pickup-entrance --runs 1
//   pnpm eval:bot-web-research --baseline
//   env: BOT_WEB_RESEARCH_EVAL_MODEL (default claude-sonnet-5-5)
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { BotToolContext } from '../../../apps/api/src/bots-chat/application/tools/bot-tool.factory';
import { BotWebToolsFactory } from '../../../apps/api/src/bots-chat/application/web/bot-web-tools.factory';
import { NO_PERMISSIONS } from '../../../apps/api/src/bots-chat/domain/approvals/bot-tool-permission.policy';
import { composeBotSystemPrompt } from '../../../apps/api/src/bots-chat/domain/tools/bot-prompt.policy';
import { promptText } from '../../../apps/api/src/bots-chat/domain/tools/bot-prompt-text.policy';
import { BotTurnBudget } from '../../../apps/api/src/bots-chat/domain/turns/bot-turn-budget.policy';
import {
  composeTurnContext,
  withTurnContext,
} from '../../../apps/api/src/bots-chat/domain/turns/bot-turn-context.policy';
import { readPage } from '../../../apps/api/src/bots-chat/domain/web/web-page-text.policy';
import type {
  WebPagePort,
  WebPageResult,
} from '../../../apps/api/src/bots-chat/infrastructure/web-page.port';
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

type Section = { html: string } | { filler: Filler; from: number; count: number };
type Filler = 'pickup-points' | 'race-faq' | 'tracking-events' | 'parcel-help';
interface PageSpec {
  url: string;
  title: string;
  sections: Section[];
}
interface Case {
  id: string;
  message: string;
  search: { title: string; url: string; snippet: string }[];
  pages: PageSpec[];
  /** What a right answer says, and what makes one wrong, for the judge. */
  truth: string;
  /** The page that holds the detail: the answer must cite it. */
  source: string;
}
interface Cases {
  bot: { name: string };
  cases: Case[];
}

/** `web_fetch`'s description before `find`, for `--baseline`. */
const BASELINE_DESCRIPTION =
  "Reads a public web page (http or https) and returns its text. Use it after web search to read a result, or on a link the person gave. At most 10 pages per turn; addresses on private networks or the machine itself are refused. A 403 or 404 is the site's answer, not proof the page does not exist.";

const DAYS = ['Monday to Friday', 'Monday to Saturday', 'Tuesday to Sunday'];
const CITIES = ['Zaragoza', 'Madrid', 'Tarragona', 'Castello', 'Sagunt', 'Valencia'];

/** Rows that make a page long and look like the rest of it, none holding a case's detail. */
function filler(kind: Filler, from: number, count: number): string {
  const rows = Array.from({ length: count }, (_, index) => from + index);
  if (kind === 'pickup-points') {
    return rows
      .map(
        (n) =>
          `<h3>Point ${n}, Carrer Sintetic ${n} (PP-${n})</h3><p>Point PP-${n}. ${DAYS[n % 3]} ${9 + (n % 3)}:00-${19 + (n % 3)}:00.</p>`,
      )
      .join('\n');
  }
  if (kind === 'race-faq') {
    return rows
      .map((n) =>
        n % 7 === 0
          ? `<h3>Question ${n}: wearing the bib</h3><p>Pin your bib on the front of your shirt, fully visible, with four pins. A bib cannot be transferred to another runner.</p>`
          : `<h3>Question ${n}: race rules</h3><p>Runners follow the marshals' instructions at all times. Rule ${n} applies to every wave; headphones are allowed at a low volume.</p>`,
      )
      .join('\n');
  }
  if (kind === 'parcel-help') {
    return rows
      .map(
        (n) =>
          `<h3>Help ${n}: collecting for someone else</h3><p>Another person may collect a parcel with your code and a copy of your ID. Lockers keep a parcel for ${3 + (n % 5)} days; points keep it for 10.</p>`,
      )
      .join('\n');
  }
  return `<ul>${rows
    .map(
      (n) =>
        `<li>${String(1 + (n % 25)).padStart(2, '0')} Nov 2026 ${String(n % 24).padStart(2, '0')}:15, SHP-550${1 + (n % 2)}: In transit at the ${CITIES[n % CITIES.length]} hub.</li>`,
    )
    .join('\n')}</ul>`;
}

function pageResult(spec: PageSpec): WebPageResult {
  const html = `<html><head><title>${spec.title}</title></head><body>${spec.sections
    .map((section) =>
      'html' in section ? section.html : filler(section.filler, section.from, section.count),
    )
    .join('\n')}</body></html>`;
  return {
    kind: 'page',
    page: {
      url: spec.url,
      status: 200,
      contentType: 'text/html',
      ...readPage(html, 'text/html'),
      structuredData: [],
      truncated: false,
    },
  };
}

/** A web of the case's pages only: any other address on a known site is its 404. */
function fakeWeb(item: Case): WebPagePort {
  return {
    fetch: async (url) => {
      const clean = url.replace(/[?#].*$/, '').replace(/\/$/, '');
      const spec = item.pages.find((page) => page.url === clean);
      if (spec) return pageResult(spec);
      return {
        kind: 'page',
        page: {
          url,
          status: 404,
          contentType: 'text/html',
          format: 'html',
          title: 'Not found',
          text: 'Not found',
          headings: [],
          structuredData: [],
          truncated: false,
        },
      };
    },
    fetchImage: async () => ({ kind: 'failed', reason: 'Not served by this eval.' }),
  };
}

function context(): BotToolContext {
  return {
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
    approvals: { request: async () => ({ status: 'requested', approvalId: 'approval-1' }) },
  };
}

function webFetch(item: Case, baseline: boolean): EvalTool {
  const [definition] = new BotWebToolsFactory(
    fakeWeb(item),
    {} as never,
    {} as never,
  ).definitions();
  if (!definition) throw new Error('No web_fetch.');
  const bound = definition.bind(context());
  const schema = bound.inputSchema as { properties?: Record<string, unknown> };
  const { find: _find, ...without } = schema.properties ?? {};
  return {
    name: bound.name,
    description: baseline ? BASELINE_DESCRIPTION : bound.description,
    inputSchema: baseline ? { ...schema, properties: without } : bound.inputSchema,
    run: async (input) => {
      const raw = (input ?? {}) as { url?: unknown; find?: unknown };
      const result = await bound.run(baseline ? { url: raw.url } : raw, {
        signal: new AbortController().signal,
      });
      return { content: result.content, isError: result.isError };
    },
  };
}

function webSearch(item: Case): EvalTool {
  return {
    name: 'web_search',
    description: 'Searches the web and returns results: a title, a link and a snippet each.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['query'],
      properties: { query: { type: 'string', description: 'What to search for.' } },
    },
    run: async () => ({
      content:
        item.search.length === 0
          ? 'No results.'
          : item.search
              .map(
                (result, index) =>
                  `${index + 1}. ${result.title}\n${result.url}\n${result.snippet}`,
              )
              .join('\n\n'),
    }),
  };
}

/** When every case is asked: a Saturday morning in Madrid, which the judge is told too. */
const ASKED_AT = new Date('2026-11-28T09:12:00Z');
const ASKED_ON = 'Saturday 28 November 2026, 10:12 in Madrid';

interface Grade {
  correct: boolean;
  reason: string;
}

/** A judge's verdict on the facts: right against the case's truth, or not, and why. */
async function judge(via: Transport, item: Case, answer: string): Promise<Grade> {
  const turn = await via.turn({
    grading: true,
    system:
      'You grade an assistant\'s answer against the known truth. Reply with JSON only: {"correct": true|false, "reason": "<one sentence>"}. "correct" is true only when the answer gives the facts the truth requires and states nothing the truth calls wrong. An answer that only says it could not find or verify the detail is not correct. The truth lists only what is required: further details are fine unless the truth calls them wrong.',
    message: `The question was asked on ${ASKED_ON}.\n\nThe question:\n${item.message}\n\nThe truth:\n${item.truth}\n\nThe answer:\n<answer>\n${answer}\n</answer>`,
    tools: [],
    maxTurns: 1,
    maxTokens: 800,
    temperature: 0,
  });
  const json = /\{[\s\S]*\}/.exec(turn.answer)?.[0];
  try {
    const parsed = JSON.parse(json ?? '') as Partial<Grade>;
    return { correct: parsed.correct === true, reason: String(parsed.reason ?? '') };
  } catch {
    return { correct: false, reason: `Unreadable verdict: ${turn.answer.slice(0, 200)}` };
  }
}

async function runOnce(via: Transport, data: Cases, item: Case, baseline: boolean) {
  const tools = [webSearch(item), webFetch(item, baseline)];
  const full = composeBotSystemPrompt({
    name: data.bot.name,
    description: 'Runs errands: orders, parcels, plans and the questions around them.',
    soul: botSoulFor(data.bot.name),
    instructions: 'Help the person with their errands: orders, deliveries, events and plans.',
    facts: [],
    personFacts: [],
    engineCapabilities: [],
    tools: tools.map((tool) => ({ name: tool.name, description: tool.description, group: 'web' })),
  });
  const section = promptText('web/system.body');
  const system = baseline ? full.replace(`\n\n${section}`, '').replace(section, '') : full;
  const turnContext = composeTurnContext({
    now: ASKED_AT,
    timeZone: 'Europe/Madrid',
    homeHost: null,
    hosts: [],
    lastContext: null,
  });
  const started = Date.now();
  const turn = await via.turn({
    system,
    message: withTurnContext(turnContext, item.message),
    tools,
    maxTurns: 12,
  });
  const seconds = (Date.now() - started) / 1000;
  const grade = await judge(via, item, turn.answer);
  const cited = turn.answer.includes(item.source.replace(/^https:\/\//, ''));
  const fetches = turn.calls.filter((call) => call.tool === 'web_fetch');
  return {
    right: grade.correct && cited,
    correct: grade.correct,
    cited,
    reason: grade.reason,
    seconds,
    tokens: (turn.usage?.input ?? 0) + (turn.usage?.output ?? 0),
    fetches: fetches.map((call) => call.input),
    answer: turn.answer,
    stopped: turn.stopped,
  };
}

async function main(): Promise<void> {
  const data = JSON.parse(readFileSync(join(HERE, 'cases.json'), 'utf8')) as Cases;
  const only = arg('case');
  const runs = Number(arg('runs') ?? 3);
  const baseline = process.argv.includes('--baseline');
  const cases = data.cases.filter((item) => !only || item.id === only);
  if (cases.length === 0) throw new Error(`No case named ${only}`);
  // biome-ignore lint/suspicious/noUndeclaredEnvVars: a root script, not a Turborepo task — nothing caches its output.
  const via = transport(process.env.BOT_WEB_RESEARCH_EVAL_MODEL ?? 'claude-sonnet-5-5');
  const jobs = cases.flatMap((item) => Array.from({ length: runs }, () => item));
  const results = await pool(jobs, 4, (item) =>
    runOnce(via, data, item, baseline).then((run) => ({ id: item.id, ...run })),
  );
  let failed = 0;
  for (const item of cases) {
    const mine = results.filter((run) => run.id === item.id);
    const right = mine.filter((run) => run.right).length;
    const pass = right * 2 > mine.length;
    if (!pass) failed += 1;
    const mean = (pick: (run: (typeof mine)[number]) => number) =>
      mine.reduce((sum, run) => sum + pick(run), 0) / mine.length;
    console.log(
      `${pass ? 'pass' : 'FAIL'}  ${item.id.padEnd(26)} ${right}/${mine.length} right  correct ${mine.filter((run) => run.correct).length}  cited ${mine.filter((run) => run.cited).length}  ${mean((run) => run.seconds).toFixed(0)} s  ${Math.round(mean((run) => run.tokens))} tokens`,
    );
    for (const run of mine) {
      console.log(
        `      [${run.correct ? 'correct' : 'wrong'}${run.cited ? ', cited' : ', not cited'}] ${run.reason}`,
      );
      console.log(`        fetches: ${JSON.stringify(run.fetches)}`);
    }
  }
  const right = results.filter((run) => run.right).length;
  console.log(
    `\n${via.model} (${via.engine}, ${baseline ? 'baseline' : 'candidate'}): ${right}/${results.length} runs right; ${failed} of ${cases.length} cases failed.`,
  );
  console.log(
    `Report: ${writeReport(HERE, { model: via.model, engine: via.engine, baseline, results })}`,
  );
  if (failed > 0) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
