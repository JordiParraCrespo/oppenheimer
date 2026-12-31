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
import { type Check, check } from '@oppenheimer/evals-sdk';
import { evalCommand } from '@oppenheimer/evals-sdk/node';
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
  actualTurn,
  type EvalTool,
  fromApi,
  type Transport,
  type Turn,
  transport,
  turnLine,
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
  const graded = await actualTurn(via, {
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

const data = JSON.parse(readFileSync(join(HERE, 'cases.json'), 'utf8')) as Cases;
const via = transport(process.env.BOT_LANGUAGE_EVAL_MODEL ?? 'claude-sonnet-5-5');

function answer(item: Case): Promise<Turn> {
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
  return actualTurn(via, {
    system,
    message: [renderTranscript(item.history ?? []), withTurnContext(context, item.message)]
      .filter(Boolean)
      .join('\n\n'),
    tools: TOOLS,
    maxTurns: 4,
  });
}

async function grade(turn: Turn, item: Case): Promise<Check[]> {
  if (!turn.answer.trim()) return [check('replies', false)];
  const language = await languageOf(via, turn.answer);
  return [check(`replies in ${item.want.join(' or ')}`, item.want.includes(language), language)];
}

evalCommand({
  dir: HERE,
  about: { model: via.model, engine: via.engine },
  cases: data.cases,
  variants: { bot: null },
  parallel: 8,
  turn: answer,
  grade,
  show: (turn) => turnLine(turn),
});
