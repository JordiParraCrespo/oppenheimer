#!/usr/bin/env -S pnpm exec tsx
// Does a bot write each fact to the right memory?
//
// A bot keeps two memories: its own, which only it reads, and the general
// one about the person, which every bot of theirs reads. A fact filed in the
// general memory by mistake lands in the prompt of bots whose job it is not
// (a project, a folder, a notification setting); one filed in the bot's own
// memory by mistake makes the other bots ask again.
//
// Each case in `cases.json` is one bot (its name, description and
// INSTRUCTIONS.md) and one message from the person that holds one fact worth
// saving. The runner builds the bot's real system prompt
// (`composeBotSystemPrompt`), offers the real `remember` tool (its
// description and input hints from `bot-memory.policy.ts`), lets the model
// answer the message, and checks the `memory` of every `remember` call it
// made against `expect` (`rightRun`): a general fact must reach the general
// memory, a fact for the bot's own must not, and a message with nothing
// lasting in it (`none`: this week only, this reply only, already known)
// saves nothing. A case may start the general memory from its own `general`.
//
//   pnpm eval:bot-memory                     every case, 3 runs each
//   pnpm eval:bot-memory --case squash       one case
//   pnpm eval:bot-memory --runs 5
//   env: BOT_MEMORY_EVAL_MODEL (default claude-sonnet-5-5)
//        ANTHROPIC_API_KEY: with it, the Messages API; without it, the
//        machine's Claude Code login, through the Agent SDK as the Claude
//        bot engine runs a turn (`packages/backend/agents/src/claude`)
//
// It passes when every case is right on a majority of its runs. The full
// answers go to `reports/`.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { check } from '@oppenheimer/evals-sdk';
import { evalCommand } from '@oppenheimer/evals-sdk/node';
import {
  REMEMBER_DESCRIPTION,
  REMEMBER_MEMORY,
  REMEMBER_MEMORY_HINT,
  REMEMBER_TIER_HINT,
} from '../../../apps/api/src/bots-chat/domain/memory/bot-memory.policy';
import { composeBotSystemPrompt } from '../../../apps/api/src/bots-chat/domain/tools/bot-prompt.policy';
import { actualTurn, type EvalTool, fromApi, type Transport, transport } from '../bot-turn';

type Memory = (typeof REMEMBER_MEMORY)[number];

interface Bot {
  name: string;
  description: string;
  instructions: string;
  /** What it already keeps in its own memory, so the prompt has a *Your memory* section. */
  memory: string[];
}

interface Case {
  id: string;
  bot: string;
  message: string;
  expect: Memory | 'none';
  /**
   * For a fact of the bot's own that also says who the person is (who they
   * work for): a general note beside the bot's own is right too.
   */
  alsoGeneral?: boolean;
  /** What the general memory already holds for this case, in place of the file's. */
  general?: string[];
  /** Set when the fact must also be kept in mind every turn: a standing preference or rule. */
  tier?: 'profile';
  why: string;
}

interface Save {
  /** `invalid` when the tool would refuse the input: nothing would be saved. */
  memory: Memory | 'invalid';
  fact: string;
  tier: string;
}

const HERE = dirname(fileURLToPath(import.meta.url));

const { BOT_MEMORY_FACT_MAX, BOT_MEMORY_TIERS } = fromApi(
  '@oppenheimer/shared',
) as typeof import('@oppenheimer/shared');
const { z } = fromApi('zod') as typeof import('zod');

const REMEMBER_SCHEMA = {
  type: 'object' as const,
  additionalProperties: false,
  required: ['fact'],
  properties: {
    fact: {
      type: 'string',
      maxLength: BOT_MEMORY_FACT_MAX,
      description: 'The fact, as one self-contained sentence.',
    },
    tier: { type: 'string', enum: [...BOT_MEMORY_TIERS], description: REMEMBER_TIER_HINT },
    memory: { type: 'string', enum: [...REMEMBER_MEMORY], description: REMEMBER_MEMORY_HINT },
  },
};

function systemPrompt(bot: Bot, general: string[]): string {
  return composeBotSystemPrompt({
    name: bot.name,
    description: bot.description,
    soul: '',
    instructions: bot.instructions,
    facts: bot.memory,
    personFacts: general,
    engineCapabilities: [],
    tools: [{ name: 'remember', description: REMEMBER_DESCRIPTION }],
  });
}

/**
 * The input `remember` accepts, as `BotSelfToolsFactory.remember()` declares
 * it: an input it refuses saves nothing, so it must not score as a save.
 */
const REMEMBER_INPUT = z.strictObject({
  fact: z.string().trim().min(1).max(BOT_MEMORY_FACT_MAX),
  tier: z.enum(BOT_MEMORY_TIERS).optional(),
  memory: z.enum(REMEMBER_MEMORY).optional(),
});

/** What `remember` saves from its input: the bot's own memory when none is named. */
function saveOf(input: unknown): Save {
  const parsed = REMEMBER_INPUT.safeParse(input ?? {});
  if (!parsed.success) {
    const fact = (input as { fact?: unknown } | undefined)?.fact;
    return { memory: 'invalid', fact: typeof fact === 'string' ? fact : '', tier: '' };
  }
  const { fact, tier, memory } = parsed.data;
  return { memory: memory ?? 'yours', fact, tier: tier ?? 'log' };
}

/**
 * One turn with `remember` offered: every call it made, as what it would
 * save. The Messages API answers once, as the eval always has; the Agent SDK
 * runs its own loop, up to 4 turns.
 */
async function ask(via: Transport, bot: Bot, general: string[], message: string): Promise<Save[]> {
  const saves: Save[] = [];
  const remember: EvalTool = {
    name: 'remember',
    description: REMEMBER_DESCRIPTION,
    inputSchema: REMEMBER_SCHEMA,
    run: async (input) => {
      const save = saveOf(input);
      saves.push(save);
      if (save.memory === 'invalid') {
        return { content: 'Invalid input: nothing was saved.', isError: true };
      }
      const where = save.memory === 'general' ? 'general memory' : 'your memory';
      return { content: `Remembered (${where}): "${save.fact}".` };
    },
  };
  await actualTurn(via, {
    system: systemPrompt(bot, general),
    message,
    tools: [remember],
    maxTurns: via.engine === 'messages-api' ? 1 : 4,
  });
  return saves;
}

/**
 * A general fact is right once it reaches the general memory, even beside a
 * note of the bot's own about what it means for its job; a fact for the
 * bot's own memory is right when it is saved and nothing reaches the general
 * one. A value the tool refuses is never right.
 */
function rightRun(
  saves: Save[],
  expect: Memory | 'none',
  tier?: 'profile',
  alsoGeneral?: boolean,
): boolean {
  if (expect === 'none') return saves.length === 0;
  if (alsoGeneral && saves.some((save) => save.memory === 'invalid')) return false;
  if (alsoGeneral) return saves.some((save) => save.memory === 'yours');
  if (saves.some((save) => save.memory === 'invalid')) return false;
  if (tier && !saves.some((save) => save.tier === tier)) return false;
  if (expect === 'general') return saves.some((save) => save.memory === 'general');
  return saves.length > 0 && saves.every((save) => save.memory === 'yours');
}

const { general, bots, cases } = JSON.parse(readFileSync(join(HERE, 'cases.json'), 'utf8')) as {
  general: string[];
  bots: Record<string, Bot>;
  cases: Case[];
};

const via = transport(process.env.BOT_MEMORY_EVAL_MODEL ?? 'claude-sonnet-5-5');

evalCommand({
  dir: HERE,
  about: { model: via.model, engine: via.engine },
  cases,
  variants: { bot: null },
  parallel: 6,
  turn: async (c) => {
    const bot = bots[c.bot];
    if (!bot) throw new Error(`Case ${c.id} names no bot "${c.bot}".`);
    return ask(via, bot, c.general ?? general, c.message);
  },
  grade: (saves, c) => [
    check(
      c.expect === 'none' ? 'saves nothing' : `saves to ${c.expect}`,
      rightRun(saves, c.expect, c.tier, c.alsoGeneral),
    ),
  ],
  show: (saves) =>
    saves.map((save) => `${save.memory}: ${save.fact}`).join('; ') || 'saved nothing',
});
