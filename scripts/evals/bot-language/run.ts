#!/usr/bin/env -S pnpm exec tsx
// Which language does a bot answer in? The one the person writes in, unless
// they ask for another: a saved preference does not turn "Hola!" into an
// English chat. README.md has the incident, the cases and the results.
//
// Each case builds the bot's real system prompt, turn context and transcript
// from synthetic facts and messages, runs one turn, and has a grader name the
// language of the reply. A run is right when that is one of the case's
// `want`; a case passes on a majority of its runs, and the eval exits 1 when
// any case fails.
//
//   pnpm eval:bot-language                       every case, 3 runs each
//   pnpm eval:bot-language --case hola-new-bot --runs 5
//   env: BOT_LANGUAGE_EVAL_MODEL (default claude-sonnet-5-5)
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  REMEMBER_DESCRIPTION,
  REMEMBER_MEMORY,
} from '../../../apps/api/src/bots-chat/domain/memory/bot-memory.policy';
import { composeBotSystemPrompt } from '../../../apps/api/src/bots-chat/domain/tools/bot-prompt.policy';
import {
  composeTurnContext,
  withTurnContext,
} from '../../../apps/api/src/bots-chat/domain/turns/bot-turn-context.policy';
import { renderTranscript } from '../../../packages/backend/agents/src/claude/claude-options';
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

const LANGUAGES = ['en', 'es', 'ca', 'es-or-ca', 'other'] as const;
type Language = (typeof LANGUAGES)[number];

interface Case {
  id: string;
  /** No job yet, so the prompt carries Getting started. */
  newBot?: boolean;
  /** The bot's instructions, when not the file's `job`. */
  job?: string;
  /** Where the file's `englishMemory` is kept: the general memory, the bot's own, or its dated log. */
  generalMemory?: boolean;
  ownMemory?: boolean;
  logMemory?: boolean;
  /** Another fact in the bot's own memory. */
  ownFact?: string;
  history?: { role: 'user' | 'assistant'; text: string }[];
  message: string;
  want: Language[];
  why?: string;
}
interface Cases {
  bot: { name: string };
  job: string;
  englishMemory: string;
  cases: Case[];
}

const TOOLS: (EvalTool & { group: 'self' | 'sessions' })[] = [
  {
    name: 'remember',
    group: 'self',
    description: REMEMBER_DESCRIPTION,
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['fact'],
      properties: {
        fact: { type: 'string' },
        tier: { type: 'string', enum: ['profile', 'log'] },
        memory: { type: 'string', enum: [...REMEMBER_MEMORY] },
      },
    },
    run: async () => ({ content: 'Saved.' }),
  },
  {
    name: 'sessions_start',
    group: 'sessions',
    description: 'Starts a coding agent session on a host.',
    inputSchema: { type: 'object', additionalProperties: true, properties: {} },
    run: async () => ({ content: 'No hosts paired yet.', isError: true }),
  },
];

const GRADER = `You name the language a chat reply is written in. Judge the sentences, not names, code or borrowed technical words. Answer with exactly one of these and nothing else:
en: English
es: Spanish
ca: Catalan
es-or-ca: every word is valid in both Spanish and Catalan (a bare "Hola!")
other: another language, or a reply that mixes two of them, or no words`;

async function languageOf(via: Transport, reply: string): Promise<Language> {
  const graded = await via.turn({
    system: GRADER,
    message: `<reply>\n${reply}\n</reply>`,
    tools: [],
    maxTurns: 1,
    grading: true,
  });
  const label = graded.answer.trim();
  const language = LANGUAGES.find((known) => known === label);
  if (!language) throw new Error(`The grader answered "${label}", not a language it was given.`);
  return language;
}

async function runOnce(via: Transport, data: Cases, item: Case) {
  const { englishMemory } = data;
  const system = composeBotSystemPrompt({
    name: data.bot.name,
    description: '',
    soul: botSoulFor(data.bot.name),
    instructions: item.newBot ? '' : (item.job ?? data.job),
    facts: [...(item.ownMemory ? [englishMemory] : []), ...(item.ownFact ? [item.ownFact] : [])],
    personFacts: item.generalMemory ? [englishMemory] : [],
    engineCapabilities: [],
    tools: TOOLS,
  });
  const context = composeTurnContext({
    now: new Date('2026-12-22T09:30:00Z'),
    timeZone: 'Europe/Madrid',
    homeHost: null,
    hosts: [],
    lastContext: null,
    memory: {
      log: item.logMemory
        ? [{ content: englishMemory, createdAt: new Date('2026-12-01T10:00:00Z'), scope: 'bot' }]
        : [],
      toRecall: 0,
    },
  });
  const turn = await via.turn({
    system,
    message: [renderTranscript(item.history ?? []), withTurnContext(context, item.message)]
      .filter(Boolean)
      .join('\n\n'),
    tools: TOOLS,
    maxTurns: 4,
  });
  if (!turn.answer.trim()) {
    return { right: false, language: null, answer: '', calls: turn.calls, stopped: turn.stopped };
  }
  const language = await languageOf(via, turn.answer);
  return {
    right: item.want.includes(language),
    language,
    answer: turn.answer,
    calls: turn.calls,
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
  const via = transport(process.env.BOT_LANGUAGE_EVAL_MODEL ?? 'claude-sonnet-5-5');
  const jobs = cases.flatMap((item) => Array.from({ length: runs }, () => item));
  const results = await pool(jobs, 8, (item) =>
    runOnce(via, data, item).then((run) => ({ id: item.id, ...run })),
  );
  let failed = 0;
  for (const item of cases) {
    const mine = results.filter((run) => run.id === item.id);
    const right = mine.filter((run) => run.right).length;
    const pass = right * 2 > mine.length;
    if (!pass) failed += 1;
    const got = mine.map((run) => run.language ?? run.stopped ?? 'no reply').join(', ');
    console.log(
      `${pass ? 'pass' : 'FAIL'}  ${item.id.padEnd(31)} ${right}/${mine.length}  wanted ${item.want.join(' or ')}; got ${got}`,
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
