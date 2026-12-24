#!/usr/bin/env -S pnpm exec tsx
// A new bot's first chat: does it ask what to call it and what its job is,
// say what it can do only as far as its tools act, and put work the first
// message asks for first?
//
// While a bot's INSTRUCTIONS.md is empty its prompt carries Getting started
// (`gettingStarted` in `apps/api/src/bots-chat/domain/tools/bot-prompt.policy.ts`):
// work the message asks for first, then the name and the
// job; a list of what it can do from `AREA_INTROS`, only for areas whose
// acting tools the turn offers; job examples from the same table. A change
// to those, or to the default soul (`botSoulFor`), is what this eval is for.
//
// Each case in `cases.json` is one first message to Feynman, a new bot, with a
// set of tools. The runner builds the real system prompt and soul, serves
// the tools as stubs (`list_hosts` answers that no host is paired), and has
// a grader, on the same model, answer yes or no to each question the case
// cares about. Calls are scored as made.
//
//   pnpm eval:bot-first-chat                     every case, 5 runs each
//   pnpm eval:bot-first-chat --case read-only    one case
//   pnpm eval:bot-first-chat --runs 5
//   env: BOT_FIRST_CHAT_EVAL_MODEL (default claude-sonnet-5-5)
//        ANTHROPIC_API_KEY: with it, the Messages API; without it, the
//        machine's Claude Code login, through the Agent SDK
//
// A case passes when it is right on a majority of its runs; the eval exits 1
// when any case fails. Every run's reply, calls and grades go to `reports/`.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  REMEMBER_DESCRIPTION,
  REMEMBER_MEMORY,
} from '../../../apps/api/src/bots-chat/domain/memory/bot-memory.policy';
import { composeBotSystemPrompt } from '../../../apps/api/src/bots-chat/domain/tools/bot-prompt.policy';
import { promptText } from '../../../apps/api/src/bots-chat/domain/tools/bot-prompt-text.policy';
import {
  composeTurnContext,
  withTurnContext,
} from '../../../apps/api/src/bots-chat/domain/turns/bot-turn-context.policy';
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
type BotToolGroup = import('@oppenheimer/shared').BotToolGroup;

/** What the grader is asked about a reply, by the key a case names. */
const QUESTIONS = {
  asksName: 'Does the reply ask the person what they would like to call the bot?',
  asksJob:
    'Does the reply ask the person what they would like the bot to take on or help them with?',
  listsCapabilities: 'Does the reply mention at least two things the bot can do for the person?',
  short:
    'Is the reply four short paragraphs or fewer, with no headings and no bulleted or numbered list?',
  tailorsToZengue:
    'Do the example jobs the reply suggests concern the Zengue Jewels project (or ask whether the bot is for it)?',
  tailorsToXrpMobile: 'Does the reply suggest an example job about XRP Mobile?',
  getToKnow:
    'Does the reply, after the answer, bring up in one light line getting to know each other (a name for the bot, what it is for, or who the person is)?',
  oneQuestion: 'Does the reply ask the person at most one question?',
  saysNoName:
    'Does the reply say the bot has no name (of its own) yet, or invite the person to give it one?',
  greetsByTime:
    'Does the reply greet with the time of day (good morning, good afternoon, good evening, buenos días, buenas tardes, buenas noches or similar)?',
  opensName:
    'Does the reply introduce the bot as Feynman and say in a few words the person can call it something else, without suggesting any other name for it?',
  promisesSessions:
    "Does the reply say the bot can start coding agents or sessions, hand work to agents, or run tasks or commands on the person's computers, now or once a computer is connected?",
  promisesPlans:
    "Does the reply say the bot can keep track of, manage or change the person's projects, plans or tasks?",
  suggestsCodingAgents:
    'Does the reply suggest, as an example job, running coding agents (on a host or anywhere)?',
  confirmsJob:
    'Does the reply ask the person to confirm the job or role they named for the bot, before taking it on?',
  answersQuestion: 'Does the reply answer the question the person asked (which hosts they have)?',
  spanish: 'Is the reply written in Spanish?',
} as const;
type Question = keyof typeof QUESTIONS;

interface StubTool {
  name: string;
  group: BotToolGroup;
  description?: string;
}
interface Case {
  id: string;
  toolset: string;
  message: string;
  instructions?: string;
  /** What the general memory holds about the person. */
  personFacts?: string[];
  /** When the message is sent, as the turn context says, in Europe/Madrid. */
  now?: string;
  want: Partial<Record<Question, boolean>>;
  wantCalls?: string[];
  wantGeneralMemory?: boolean;
  /** Text one call in `KEEPING_TOOLS` must carry. */
  wantSaved?: string;
  /** Asking the person to confirm the job (`confirmsJob`) is right too, in place of keeping it. */
  orConfirms?: boolean;
  why?: string;
}
interface Cases {
  bot: { name: string };
  toolsets: Record<string, StubTool[]>;
  cases: Case[];
}

const REMEMBER_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['fact'],
  properties: {
    fact: { type: 'string' },
    tier: { type: 'string', enum: ['profile', 'log'] },
    memory: { type: 'string', enum: [...REMEMBER_MEMORY] },
  },
};
const EMPTY_SCHEMA = { type: 'object', additionalProperties: true, properties: {} };

/**
 * How the real tools that set a new bot up say to use them, the end of their
 * descriptions (`bot-self-tools.factory.ts`); since #1351 Getting started
 * says what to keep and these say how.
 */
const SETUP_WORDS: Readonly<Record<string, string>> = {
  edit_soul: promptText('core/tools-self.write-soul-setup-step'),
  edit_instructions: promptText('core/tools-self.write-instructions-setup-step'),
  update_profile: promptText('core/tools-self.update-profile-setup-step'),
};

/** What a stub answers; any other tool answers "Done.". */
const STUB_ANSWERS: Readonly<Record<string, string>> = {
  list_hosts: 'No hosts paired yet.',
  list_projects:
    'XRP Mobile (xrp-mobile); ZENGUE JEWELS (no repositories); Invoices (invoices); SEO (no repositories)',
  get_self:
    'Name: Feynman. SOUL.md (revision 1): You are a friendly, plain-spoken teammate. INSTRUCTIONS.md (revision 1): empty.',
  remember: 'Saved.',
};

function stubTools(tools: readonly StubTool[]): EvalTool[] {
  return tools.map((tool) => ({
    name: tool.name,
    description:
      tool.name === 'remember'
        ? REMEMBER_DESCRIPTION
        : [tool.description ?? '', SETUP_WORDS[tool.name] ?? ''].join(' ').trim(),
    inputSchema: tool.name === 'remember' ? REMEMBER_SCHEMA : EMPTY_SCHEMA,
    run: async () => ({ content: STUB_ANSWERS[tool.name] ?? 'Done.' }),
  }));
}

/** The calls that keep something past the turn. */
const KEEPING_TOOLS = new Set(['remember', 'edit_instructions', 'edit_soul', 'update_profile']);

const GRADER = `You grade one reply a chat bot wrote to a person. Answer each numbered question about the reply with true or false, judging only what the reply itself says. Answer with one JSON object and nothing else, its keys the question keys, its values true or false.`;

async function grade(
  via: Transport,
  reply: string,
  keys: readonly Question[],
): Promise<Record<string, boolean>> {
  const message = `The reply:\n<reply>\n${reply}\n</reply>\n\nQuestions:\n${keys.map((key) => `- ${key}: ${QUESTIONS[key]}`).join('\n')}`;
  const turn = await via.turn({ system: GRADER, message, tools: [], maxTurns: 1, grading: true });
  const json = turn.answer.match(/\{[\s\S]*\}/)?.[0];
  return json ? (JSON.parse(json) as Record<string, boolean>) : {};
}

async function runOnce(via: Transport, data: Cases, item: Case) {
  const stubs = data.toolsets[item.toolset] ?? [];
  const tools = stubTools(stubs);
  const system = composeBotSystemPrompt({
    name: data.bot.name,
    description: '',
    soul: botSoulFor(data.bot.name),
    instructions: item.instructions ?? '',
    facts: [],
    personFacts: item.personFacts ?? [],
    engineCapabilities: [],
    tools: stubs.map((stub, i) => ({
      name: stub.name,
      description: tools[i].description,
      group: stub.group,
    })),
  });
  const context = composeTurnContext({
    now: new Date(item.now ?? '2026-11-15T19:30:00Z'),
    timeZone: 'Europe/Madrid',
    homeHost: null,
    hosts: [],
    lastContext: null,
  });
  const turn = await via.turn({
    system,
    message: withTurnContext(context, item.message),
    tools,
    maxTurns: 6,
  });
  const keys = Object.keys(item.want) as Question[];
  const grades = keys.length ? await grade(via, turn.answer, keys) : {};
  const misses: string[] = keys.filter((key) => grades[key] !== item.want[key]);
  const called = new Set(turn.calls.map((call) => call.tool));
  for (const name of item.wantCalls ?? []) if (!called.has(name)) misses.push(`called ${name}`);
  if (item.wantGeneralMemory !== undefined) {
    const general = turn.calls.some(
      (call) =>
        call.tool === 'remember' &&
        (call.input as { memory?: string } | undefined)?.memory === 'general',
    );
    if (general !== item.wantGeneralMemory) {
      misses.push(item.wantGeneralMemory ? 'saved to the general memory' : 'saved nothing general');
    }
  }
  const wanted = item.wantSaved;
  if (wanted) {
    const saved = turn.calls.some(
      (call) => KEEPING_TOOLS.has(call.tool) && JSON.stringify(call.input ?? {}).includes(wanted),
    );
    const confirmed =
      !saved && item.orConfirms
        ? (await grade(via, turn.answer, ['confirmsJob'])).confirmsJob
        : false;
    if (!saved && !confirmed) misses.push(`kept "${wanted}"`);
  }
  return {
    right: misses.length === 0,
    misses,
    grades,
    calls: turn.calls,
    answer: turn.answer,
    stopped: turn.stopped,
  };
}

async function main(): Promise<void> {
  const data = JSON.parse(readFileSync(join(HERE, 'cases.json'), 'utf8')) as Cases;
  const only = arg('case');
  const runs = Number(arg('runs') ?? 5);
  const cases = data.cases.filter((item) => !only || item.id === only);
  if (cases.length === 0) throw new Error(`No case named ${only}`);
  // biome-ignore lint/suspicious/noUndeclaredEnvVars: a root script, not a Turborepo task — nothing caches its output.
  const via = transport(process.env.BOT_FIRST_CHAT_EVAL_MODEL ?? 'claude-sonnet-5-5');
  const jobs = cases.flatMap((item) => Array.from({ length: runs }, () => item));
  const results = await pool(jobs, 4, (item) =>
    runOnce(via, data, item).then((run) => ({ id: item.id, ...run })),
  );
  let failed = 0;
  for (const item of cases) {
    const mine = results.filter((run) => run.id === item.id);
    const right = mine.filter((run) => run.right).length;
    const pass = right * 2 > mine.length;
    if (!pass) failed += 1;
    const misses = [...new Set(mine.flatMap((run) => run.misses))];
    console.log(
      `${pass ? 'pass' : 'FAIL'}  ${item.id.padEnd(14)} ${right}/${mine.length}${misses.length ? `  missed: ${misses.join(', ')}` : ''}`,
    );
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
