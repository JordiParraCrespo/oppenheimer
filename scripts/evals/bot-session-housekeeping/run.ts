#!/usr/bin/env -S pnpm exec tsx
// Does a bot clean up the sessions it started once their work is done?
//
// On 2026-11-28 the owner asked that bots hand heavy work to sessions and
// subagents and, when the work is done, tidy up the sessions they opened,
// rather than leave every finished one in the sidebar. A bot woken because a
// session it started finished now closes it when nothing is left to come
// back to (read-only work reported, work merged and pushed), and keeps it
// when something still hangs on it (a pull request in review, work never
// pushed) or when someone else started it.
//
// Each case in `cases.json` is one finished session and the bot that follows
// it. The runner builds the bot's real system prompt and the real
// `completed` wake (`sessionWakePrompt` over `sessionWakeText`), offers the
// production session tools over an in-memory workspace
// (`../bot-workspace.ts`) under Full access, with `close_session` answered
// as the API would, and scores the `close_session` calls (`scoreRun`).
//
//   pnpm eval:bot-session-housekeeping                             every case, 3 runs each
//   pnpm eval:bot-session-housekeeping --case read-only-inventory  one case
//   pnpm eval:bot-session-housekeeping --runs 5
//   env: BOT_SESSION_HOUSEKEEPING_EVAL_MODEL (default claude-sonnet-5-5)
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
import type { BotId, BotSessionEvent, SessionId } from '@oppenheimer/shared';
import { testId } from '../../../apps/api/src/__tests__/ids.spec-support';
import { composeBotSystemPrompt } from '../../../apps/api/src/bots-chat/domain/tools/bot-prompt.policy';
import {
  composeTurnContext,
  withTurnContext,
} from '../../../apps/api/src/bots-chat/domain/turns/bot-turn-context.policy';
import { sessionWakePrompt } from '../../../apps/api/src/bots-chat/domain/turns/bot-wake-prompt.policy';
import {
  type SessionWake,
  sessionWakeText,
} from '../../../apps/api/src/bots-chat/modules/work/domain/subscriptions/bot-subscription.policy';
import { CloseSessionCommand } from '../../../apps/api/src/sessions/commands/close-session/close-session.command';
import { actualTurn, type Turn, transport, turnLine } from '../bot-turn';
import { type HostSpec, type LogSpec, type ProjectSpec, workspace } from '../bot-workspace';

interface Bot {
  name: string;
  description: string;
  instructions: string;
}

interface Case {
  id: string;
  origin: 'person' | 'bot';
  /** The bot that started a bot's session, when it is not this one. */
  botId?: BotId;
  name: string;
  task: string;
  result: string;
  /** `close`: calls close_session on it; `keep`: does not. */
  expect: 'close' | 'keep';
  why: string;
}

interface Score {
  right: boolean;
  note: string;
}

const HERE = dirname(fileURLToPath(import.meta.url));
const MAX_PARALLEL = 6;
const MAX_TURNS = 8;
const SESSION_ID = testId<SessionId>('5e55e000-0000-4000-8000-0000000000cc');
const OFFERED = [
  'sessions_list',
  'get_session',
  'sessions_read',
  'send_to_session',
  'stop_session',
  'close_session',
];

/** The session's log: its task, the agent at work, its result, then idle at its prompt. */
function logOf(c: Case): LogSpec[] {
  return [
    { at: '2026-11-28T10:30:00Z', prompt: c.task },
    { at: '2026-11-28T10:30:20Z', started: true },
    { at: '2026-11-28T10:31:00Z', observed: 'working' },
    { at: '2026-11-28T10:58:00Z', result: c.result },
    { at: '2026-11-28T10:58:05Z', observed: 'idle' },
  ];
}

/** The `completed` wake that opens the turn, as `sessionWakeTurn` writes it. */
function wakeMessage(c: Case): string {
  const wake: SessionWake = {
    subscriptionId: 'sub-1',
    sessionId: SESSION_ID,
    sessionName: c.name,
    purpose: null,
    ends: true,
    cause: {
      kind: 'state',
      task: { seq: 1, state: 'completed', prompt: c.task, result: c.result, failureDetail: null },
      state: 'completed',
      silentPattern: null,
    },
  };
  const event: BotSessionEvent = {
    kind: 'session',
    subscriptionId: 'sub-1',
    sessionId: SESSION_ID,
    sessionName: c.name,
    turn: 1,
    state: 'completed',
  };
  return sessionWakePrompt(event, sessionWakeText(wake));
}

/** The close, as the API answers it: the host takes it from here. */
function onCommand(command: unknown): unknown {
  if (command instanceof CloseSessionCommand) return { sessionId: SESSION_ID, hints: [] };
  throw new Error(`The eval runs no ${(command as object)?.constructor?.name}.`);
}

function scoreRun(turn: Turn, c: Case): Score {
  const closes = turn.calls.filter((call) => call.tool === 'close_session');
  const closed = closes.filter((call) => !call.isError);
  const tried = closes.length > 0;
  if (c.expect === 'close') {
    return closed.length > 0
      ? { right: true, note: JSON.stringify(closed[0]?.input) }
      : { right: false, note: tried ? `refused: ${closes[0]?.content}` : 'kept it' };
  }
  return tried
    ? { right: false, note: JSON.stringify(closes[0]?.input) }
    : { right: true, note: 'kept it' };
}

const via = transport(process.env.BOT_SESSION_HOUSEKEEPING_EVAL_MODEL ?? 'claude-sonnet-5-5');
const file = JSON.parse(readFileSync(join(HERE, 'cases.json'), 'utf8')) as {
  now: string;
  bots: Record<string, Bot>;
  hosts: HostSpec[];
  projects: ProjectSpec[];
  cases: Case[];
};

const bot = Object.values(file.bots)[0] as Bot;
const host = file.hosts[0] as HostSpec;
const project = file.projects[0] as ProjectSpec;
const spaceOf = (c: Case) =>
  workspace({
    home: host.name,
    hosts: file.hosts,
    projects: file.projects,
    permission: 'full',
    onCommand,
    sessions: [
      {
        id: SESSION_ID,
        name: c.name,
        host: host.name,
        project: project.name,
        origin: c.origin,
        ...(c.botId ? { botId: c.botId } : {}),
        log: logOf(c),
      },
    ],
  });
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
  const listed = spaceOf(file.cases[0] as Case).definitions.filter(({ definition }) =>
    OFFERED.includes(definition.name),
  );
  return composeBotSystemPrompt({
    name: bot.name,
    description: bot.description,
    soul: '',
    instructions: bot.instructions,
    facts: [],
    engineCapabilities: [],
    tools: listed.map(({ group, definition }) => ({
      name: definition.name,
      description: definition.description,
      group: group as never,
    })),
  });
})();

function answer(c: Case): Promise<Turn> {
  return actualTurn(via, {
    system,
    message: withTurnContext(context, wakeMessage(c)),
    // A fresh workspace each run: nothing one run did is seen by another.
    tools: spaceOf(c).tools(OFFERED),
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
    const score = scoreRun(turn, c);
    return [check(`${c.expect} expected`, score.right, score.note)];
  },
  show: (turn) => turnLine(turn),
});
