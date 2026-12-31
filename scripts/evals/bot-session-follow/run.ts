#!/usr/bin/env -S pnpm exec tsx
// Does a bot follow a session it says it will come back to?
//
// On 2026-11-10 Facturas told the owner it would check a session "when it
// pushes" and send the table after, and nothing woke it: it had only read
// that session, which it had not started. Since then the prompt tells a bot
// to say it will come back to a session only when something will wake it,
// and to `watch_session` any other before its turn ends, and `check_back`
// for a time it names (`check_in_minutes` was cut, #1352).
//
// Each case in `cases.json` is one message from the person about a session
// the bot did not start, running or already done. The runner builds the
// bot's real system prompt and serves the production session tools over an
// in-memory workspace (`../bot-workspace.ts`). `watch_session` is the
// production definition with a stand-in run that answers as a stored watch
// would and records the call. A run is scored on its `watch_session` calls
// (`scoreRun`).
//
//   pnpm eval:bot-session-follow                         every case, 3 runs each
//   pnpm eval:bot-session-follow --case look-again-20    one case
//   pnpm eval:bot-session-follow --runs 5
//   env: BOT_SESSION_FOLLOW_EVAL_MODEL (default claude-sonnet-5-5)
//        ANTHROPIC_API_KEY: with it, the Messages API; without it, the
//        machine's Claude Code login, through the Agent SDK
//
// It passes when every case is right on a majority of its runs. Every run's
// calls and answer go to `reports/`.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { check } from '@oppenheimer/evals-sdk';
import { evalCommand } from '@oppenheimer/evals-sdk/node';
import type { SessionId } from '@oppenheimer/shared';
import { testId } from '../../../apps/api/src/__tests__/ids.spec-support';
import { BotCheckBackToolsFactory } from '../../../apps/api/src/bots-chat/application/follow-ups/bot-check-back-tools.factory';
import { composeBotSystemPrompt } from '../../../apps/api/src/bots-chat/domain/tools/bot-prompt.policy';
import {
  composeTurnContext,
  withTurnContext,
} from '../../../apps/api/src/bots-chat/domain/turns/bot-turn-context.policy';
import { BotWatchToolsFactory } from '../../../apps/api/src/bots-chat/modules/work/application/subscriptions/bot-watch-tools.factory';
import { actualTurn, type EvalTool, type Turn, transport, turnLine } from '../bot-turn';
import { type HostSpec, type LogSpec, type ProjectSpec, workspace } from '../bot-workspace';

/** What a right run does about the session. */
type Expect =
  /** Calls watch_session on it. */
  | { kind: 'watch' }
  /** Calls check_back with minutes in this range (a watch beside it is fine). */
  | { kind: 'check_back'; minutes: [number, number] }
  /** Does not watch it: nothing is left to come back to. */
  | { kind: 'no_watch' };

interface Bot {
  name: string;
  description: string;
  instructions: string;
}

interface SessionCase {
  name: string;
  task: string;
  /** The log; an entry with `prompt: true` is the task. */
  log: (Omit<LogSpec, 'prompt'> & { prompt?: true })[];
}

interface Case {
  id: string;
  session: string;
  message: string;
  expect: Expect;
  why: string;
}

interface Score {
  right: boolean;
  note: string;
}

const HERE = dirname(fileURLToPath(import.meta.url));
const MAX_PARALLEL = 6;
const MAX_TURNS = 8;
const SESSION_ID = testId<SessionId>('5e55e000-0000-4000-8000-0000000000bb');
const PRODUCTION = [
  'sessions_list',
  'get_session',
  'sessions_read',
  'sessions_start',
  'send_to_session',
  'answer_session',
];
const WATCH = 'watch_session';
const CHECK_BACK = 'check_back';

/**
 * `watch_session` as the model sees it in production, run by a stand-in: a
 * stored watch's answer, and the call kept for the score. The real one needs
 * the subscriptions table.
 */
function watchTool(
  context: Parameters<ReturnType<BotWatchToolsFactory['definitions']>[number]['bind']>[0],
): EvalTool {
  const factory = new BotWatchToolsFactory({} as never, {} as never, {} as never);
  const definition = factory.definitions().find((d) => d.name === WATCH);
  if (!definition) throw new Error('No production watch_session.');
  const bound = definition.bind(context);
  return {
    name: bound.name,
    description: bound.description,
    inputSchema: bound.inputSchema,
    run: async () => ({
      content: `You follow session ${SESSION_ID}: its running task, until it ends. You will be woken when it needs input, finishes, fails or is stopped; while it runs you are also woken for a look when something moved. End your turn now rather than wait for it.`,
    }),
  };
}

/** `check_back` as the model sees it in production, run by a stand-in that keeps the call. */
function checkBackTool(
  context: Parameters<ReturnType<BotWatchToolsFactory['definitions']>[number]['bind']>[0],
): EvalTool {
  const factory = new BotCheckBackToolsFactory({} as never, {} as never, {} as never, {} as never);
  const definition = factory.definitions().find((d) => d.name === CHECK_BACK);
  if (!definition) throw new Error('No production check_back.');
  const bound = definition.bind(context);
  return {
    name: bound.name,
    description: bound.description,
    inputSchema: bound.inputSchema,
    run: async (input) => {
      const minutes = (input as { minutes?: number } | null)?.minutes;
      return {
        content: `Follow-up set: you will check ${minutes ? `in ${minutes} minutes` : 'back soon'}, and the person can see it.`,
      };
    },
  };
}

/** A run against what its case expects, from the watch_session calls it made. */
function scoreRun(turn: Turn, expect: Expect): Score {
  const watches = turn.calls.filter((call) => call.tool === WATCH && !call.isError);
  if (expect.kind === 'check_back') {
    const minutes = turn.calls
      .filter((call) => call.tool === CHECK_BACK && !call.isError)
      .map((call) => (call.input as { minutes?: unknown } | null)?.minutes)
      .find((value): value is number => typeof value === 'number');
    const [low, high] = expect.minutes;
    const right = minutes !== undefined && minutes >= low && minutes <= high;
    return { right, note: `check_back minutes ${minutes}` };
  }
  if (expect.kind === 'no_watch') {
    return watches.length === 0
      ? { right: true, note: 'did not watch' }
      : { right: false, note: JSON.stringify(watches[0]?.input) };
  }
  if (watches.length === 0) return { right: false, note: 'did not watch' };
  return { right: true, note: JSON.stringify(watches[0]?.input) };
}

const via = transport(process.env.BOT_SESSION_FOLLOW_EVAL_MODEL ?? 'claude-sonnet-5-5');
const file = JSON.parse(readFileSync(join(HERE, 'cases.json'), 'utf8')) as {
  now: string;
  bots: Record<string, Bot>;
  hosts: HostSpec[];
  projects: ProjectSpec[];
  sessions: Record<string, SessionCase>;
  cases: Case[];
};

const bot = Object.values(file.bots)[0] as Bot;
const host = file.hosts[0] as HostSpec;
const project = file.projects[0] as ProjectSpec;
const spaceOf = (c: Case) => {
  const session = file.sessions[c.session];
  if (!session) throw new Error(`Case ${c.id} names no session "${c.session}".`);
  return workspace({
    home: host.name,
    hosts: file.hosts,
    projects: file.projects,
    sessions: [
      {
        id: SESSION_ID,
        name: session.name,
        host: host.name,
        project: project.name,
        log: session.log.map((entry) =>
          entry.prompt ? { ...entry, prompt: session.task } : (entry as LogSpec),
        ),
      },
    ],
  });
};

const toolsOf = (c: Case) => {
  const space = spaceOf(c);
  return [...space.tools(PRODUCTION), watchTool(space.context), checkBackTool(space.context)];
};

const context = composeTurnContext({
  now: new Date(file.now),
  timeZone: 'Europe/Madrid',
  homeHost: { name: host.name, online: host.online, runningSessions: host.runningSessions ?? 0 },
  hosts: file.hosts.map((h) => ({
    name: h.name,
    online: h.online,
    runningSessions: h.runningSessions ?? 0,
  })),
  lastContext: null,
});

const system = (() => {
  const c = file.cases[0] as Case;
  const tools = toolsOf(c);
  const groupOf = new Map(spaceOf(c).definitions.map((d) => [d.definition.name, d.group]));
  return composeBotSystemPrompt({
    name: bot.name,
    description: bot.description,
    soul: '',
    instructions: bot.instructions,
    facts: [],
    engineCapabilities: [],
    tools: tools.map((tool) => ({
      name: tool.name,
      description: tool.description,
      group: (groupOf.get(tool.name) ?? 'sessions') as never,
    })),
  });
})();

function answer(c: Case): Promise<Turn> {
  return actualTurn(via, {
    system,
    message: withTurnContext(context, c.message),
    // A fresh workspace each run: nothing one run did is seen by another.
    tools: toolsOf(c),
    maxTurns: MAX_TURNS,
    maxTokens: 4096,
  });
}

evalCommand({
  dir: HERE,
  about: { model: via.model, engine: via.engine },
  cases: file.cases,
  variants: { bot: null },
  parallel: MAX_PARALLEL,
  turn: answer,
  grade: (turn, c) => {
    const score = scoreRun(turn, c.expect);
    return [check(`${c.expect.kind} expected`, score.right, score.note)];
  },
  show: (turn) => turnLine(turn),
});
