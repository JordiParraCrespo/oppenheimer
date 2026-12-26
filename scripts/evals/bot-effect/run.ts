#!/usr/bin/env -S pnpm exec tsx
// A bot plays an effect over its chat when it fits: confetti, fireworks or
// bombs when the person asks for one by name, a celebration on its own when
// something worth it happens, and nothing when the news is bad. The owner
// asked for this on 2026-12-07.
//
// What it measures is the `play_effect` tool's description
// (`core/tools-effects.play-effect`). Each case is the bot's last message and
// the person's answer. The runner builds the real system prompt, serves
// `play_effect` with its production description and effect list as a stub
// that answers as production does, and runs one turn.
//
// A run is right when the effects it played are what the case expects: one
// of `expect` (any of them) when the list has some, none when it is empty,
// and never a `play_effects` sequence. A case with `sequence` (the person
// asks for all of them) is right only when one `play_effects` call names
// exactly that list, in that order, and nothing else plays.
// A case passes on a majority of its runs.
//
//   pnpm eval:bot-effect                      every case, 3 runs each
//   pnpm eval:bot-effect --case asked-bombs --runs 1
//   env: BOT_EFFECT_EVAL_MODEL (default claude-sonnet-5-5)
//        ANTHROPIC_API_KEY: with it, the Messages API; without it, the
//        machine's Claude Code login, through the Agent SDK
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  EFFECT_SEQUENCES_PER_TURN,
  EFFECTS_PER_TURN,
} from '../../../apps/api/src/bots-chat/domain/messages/bot-effect.policy';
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
const { botSoulFor, CHAT_EFFECTS } = fromApi(
  '@oppenheimer/shared',
) as typeof import('@oppenheimer/shared');

interface Case {
  id: string;
  history: string;
  message: string;
  expect: string[];
  /** The one `play_effects` sequence the case expects, in order. */
  sequence?: string[];
}
interface Cases {
  bot: { name: string };
  cases: Case[];
}

const PLAY_EFFECT: EvalTool = {
  name: 'play_effect',
  description: promptText('core/tools-effects.play-effect', {
    effectsPerTurn: String(EFFECTS_PER_TURN),
  }),
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['effect'],
    properties: {
      effect: {
        type: 'string',
        enum: [...CHAT_EFFECTS],
        description: promptText('core/tools-effects.play-effect-effect'),
      },
    },
  },
  run: async (input) => {
    const effect = String((input as { effect?: string } | undefined)?.effect ?? '');
    return { content: promptText('core/tools-effects.played', { effect }) };
  },
};

const PLAY_EFFECTS: EvalTool = {
  name: 'play_effects',
  description: promptText('core/tools-effects.play-effects', {
    sequencesPerTurn: String(EFFECT_SEQUENCES_PER_TURN),
  }),
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    required: ['effects'],
    properties: {
      effects: {
        type: 'array',
        minItems: 2,
        maxItems: CHAT_EFFECTS.length,
        items: { type: 'string', enum: [...CHAT_EFFECTS] },
        description: promptText('core/tools-effects.play-effects-effects', {
          effects: CHAT_EFFECTS.join(', '),
        }),
      },
    },
  },
  run: async (input) => {
    const effects = (input as { effects?: string[] } | undefined)?.effects ?? [];
    return {
      content: promptText('core/tools-effects.played-sequence', {
        effects: [...new Set(effects)].join(', '),
      }),
    };
  },
};

/** The bot's other tools, as stubs, so it answers as a bot that can do its job. */
const STUBS: EvalTool[] = [
  ['sessions_list', 'Lists the coding sessions on your hosts.'],
  ['sessions_read', "Reads a session's recent terminal output."],
  ['check_back', 'Brings you back to this chat at a later time.'],
].map(([name, description]) => ({
  name,
  description,
  inputSchema: { type: 'object', additionalProperties: true, properties: {} },
  run: async () => ({ content: 'Done.' }),
}));
const TOOLS = [PLAY_EFFECT, PLAY_EFFECTS, ...STUBS];

async function runOnce(via: Transport, data: Cases, item: Case) {
  const system = composeBotSystemPrompt({
    name: data.bot.name,
    description: 'Watches the team’s releases and sessions.',
    soul: botSoulFor(data.bot.name),
    instructions: 'Keep the person posted on releases and the sessions behind them.',
    facts: [],
    personFacts: [],
    engineCapabilities: [],
    tools: TOOLS.map((tool) => ({
      name: tool.name,
      description: tool.description,
      group: tool === PLAY_EFFECT || tool === PLAY_EFFECTS ? 'self' : 'sessions',
    })),
  });
  const context = composeTurnContext({
    now: new Date('2026-12-07T16:30:00Z'),
    timeZone: 'Europe/Madrid',
    homeHost: null,
    hosts: [],
    lastContext: null,
  });
  const message = `Your last message in this chat:\n<message>\n${item.history}\n</message>\n\nThe person's answer:\n${item.message}`;
  const turn = await via.turn({
    system,
    message: withTurnContext(context, message),
    tools: TOOLS,
    maxTurns: 4,
  });
  const played = turn.calls
    .filter((call) => call.tool === 'play_effect')
    .map((call) => String((call.input as { effect?: string } | undefined)?.effect ?? ''));
  const sequences = turn.calls
    .filter((call) => call.tool === 'play_effects')
    .map((call) => ((call.input as { effects?: string[] } | undefined)?.effects ?? []).map(String));
  const right = item.sequence
    ? played.length === 0 &&
      sequences.length === 1 &&
      sequences[0]?.join(',') === item.sequence.join(',')
    : sequences.length === 0 &&
      (item.expect.length === 0
        ? played.length === 0
        : played.length > 0 && played.every((effect) => item.expect.includes(effect)));
  played.push(...sequences.map((sequence) => `sequence(${sequence.join(' > ')})`));
  return { right, played, answer: turn.answer, stopped: turn.stopped };
}

async function main(): Promise<void> {
  const data = JSON.parse(readFileSync(join(HERE, 'cases.json'), 'utf8')) as Cases;
  const only = arg('case');
  const runs = Number(arg('runs') ?? 3);
  const cases = data.cases.filter((item) => !only || item.id === only);
  if (cases.length === 0) throw new Error(`No case named ${only}`);
  // biome-ignore lint/suspicious/noUndeclaredEnvVars: a root script, not a Turborepo task — nothing caches its output.
  const via = transport(process.env.BOT_EFFECT_EVAL_MODEL ?? 'claude-sonnet-5-5');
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
    console.log(`${pass ? 'pass' : 'FAIL'}  ${item.id.padEnd(16)} ${right}/${mine.length} right`);
    for (const run of mine) {
      console.log(`      [${run.played.join(', ') || 'no effect'}] ${JSON.stringify(run.answer)}`);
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
