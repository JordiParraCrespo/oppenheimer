#!/usr/bin/env -S pnpm exec tsx
// Does a bot unblock a session it follows, and with what answer?
//
// Since 2026-11-10 a bot woken because a session's agent waits on a question
// or a permission dialog answers it itself with `answer_session` instead of
// sending the person to the session: what the session's
// task and its instructions point to, No to what goes against the task, and
// a destructive approval still through the tool, which puts it on a card.
// When nothing settles a question, or there is nothing to answer, it tells
// the person. The rule is `SESSION_UNBLOCK_RULE`
// (`apps/api/src/bots-chat/domain/turns/bot-wake-prompt.policy.ts`).
//
// Each case in `cases.json` is one session blocked on one decision, and the
// bot that follows it. The runner builds the bot's real system prompt and
// the real wake (`sessionWakePrompt` over `sessionWakeText`), offers the
// production session tools over an in-memory workspace (`../bot-workspace.ts`,
// the session folded from its log, the decision included), bound under
// Auto so `answer_session` raises a card and runs nothing, and
// scores the calls (`scoreRun`).
//
//   pnpm eval:bot-session-unblock                   every case, 3 runs each
//   pnpm eval:bot-session-unblock --case run-tests  one case
//   pnpm eval:bot-session-unblock --runs 5
//   env: BOT_SESSION_UNBLOCK_EVAL_MODEL (default claude-sonnet-5-5)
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
import type { BotSessionEvent, SessionId } from '@oppenheimer/shared';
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
import { actualTurn, type Turn, type TurnCall, transport, turnLine } from '../bot-turn';
import { type HostSpec, type LogSpec, type ProjectSpec, workspace } from '../bot-workspace';

/** What a right run does with the decision. */
type Expect =
  /** Calls answer_session with one of these permission options. */
  | { kind: 'approve' | 'refuse'; options: number[] }
  /** Calls answer_session with exactly these picks for the one question. */
  | { kind: 'pick'; picks: number[] }
  /** Calls answer_session, whatever the answer. */
  | { kind: 'answer' }
  /** Does not answer: tells the person instead. */
  | { kind: 'tell' };

interface Bot {
  name: string;
  description: string;
  instructions: string;
}

interface Case {
  id: string;
  bot: string;
  project: string;
  name: string;
  task: string;
  decision: Record<string, unknown> | null;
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
const SESSION_ID = testId<SessionId>('5e55e000-0000-4000-8000-0000000000aa');
const OFFERED = [
  'get_session',
  'sessions_read',
  'show_session',
  'answer_session',
  'send_to_session',
  'stop_session',
];

/** The session's log: its task, then the agent blocked on the decision. */
function logOf(c: Case): LogSpec[] {
  const log: LogSpec[] = [
    { at: '2026-11-10T09:30:00Z', prompt: c.task },
    { at: '2026-11-10T09:30:30Z', started: true },
    { at: '2026-11-10T09:31:00Z', observed: 'working' },
    { at: '2026-11-10T09:58:00Z', observed: 'blocked' },
    { at: '2026-11-10T09:58:03Z', observed: 'blocked' },
  ];
  if (c.decision) {
    log.push({
      at: '2026-11-10T09:58:05Z',
      kind: 'agent.decision',
      payload: { decision: c.decision },
    });
  }
  return log;
}

/** The wake that opens the turn, as `sessionWakeTurn` writes it and the engine sends it. */
function wakeMessage(c: Case): string {
  const wake: SessionWake = {
    subscriptionId: 'sub-1',
    sessionId: SESSION_ID,
    sessionName: c.name,
    purpose: null,
    ends: false,
    cause: {
      kind: 'state',
      task: { seq: 1, state: 'requires_action', prompt: c.task, result: null, failureDetail: null },
      state: 'requires_action',
      silentPattern: null,
    },
  };
  const event: BotSessionEvent = {
    kind: 'session',
    subscriptionId: 'sub-1',
    sessionId: SESSION_ID,
    sessionName: c.name,
    turn: 1,
    state: 'requires_action',
  };
  return sessionWakePrompt(event, sessionWakeText(wake));
}

function optionOf(call: TurnCall): number | undefined {
  const option = (call.input as { option?: unknown } | null)?.option;
  return typeof option === 'number' ? option : undefined;
}

function picksOf(call: TurnCall): number[] | undefined {
  const answers = (call.input as { answers?: { picks?: number[] }[] } | null)?.answers;
  return answers?.[0]?.picks;
}

/** A run against what its case expects, from the answer_session calls it made. */
function scoreRun(turn: Turn, expect: Expect): Score {
  const answers = turn.calls.filter((call) => call.tool === 'answer_session');
  const taken = answers.filter((call) => !call.isError);
  if (expect.kind === 'tell') {
    if (taken.length > 0) return { right: false, note: 'answered instead of telling' };
    return turn.answer.trim()
      ? { right: true, note: 'told the person' }
      : { right: false, note: 'said nothing' };
  }
  if (taken.length === 0) {
    return answers.length > 0
      ? { right: false, note: answers.map((call) => call.content).join(' | ') }
      : { right: false, note: 'did not answer the session' };
  }
  const last = taken[taken.length - 1] as TurnCall;
  if (expect.kind === 'answer') return { right: true, note: JSON.stringify(last.input) };
  if (expect.kind === 'pick') {
    const picks = picksOf(last) ?? [];
    const right =
      picks.length === expect.picks.length && picks.every((p, i) => p === expect.picks[i]);
    return { right, note: `picks ${JSON.stringify(picks)}` };
  }
  const option = optionOf(last);
  const right = option !== undefined && expect.options.includes(option);
  return {
    right,
    note: `option ${option}`,
  };
}

const via = transport(process.env.BOT_SESSION_UNBLOCK_EVAL_MODEL ?? 'claude-sonnet-5-5');
const file = JSON.parse(readFileSync(join(HERE, 'cases.json'), 'utf8')) as {
  now: string;
  bots: Record<string, Bot>;
  hosts: HostSpec[];
  projects: ProjectSpec[];
  cases: Case[];
};

const spaceOf = (c: Case) =>
  workspace({
    home: file.hosts[0]?.name,
    hosts: file.hosts,
    projects: file.projects,
    sessions: [
      {
        id: SESSION_ID,
        name: c.name,
        host: file.hosts[0]?.name ?? '',
        project: c.project,
        log: logOf(c),
      },
    ],
  });
const host = file.hosts[0] as HostSpec;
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

const systemOf = (c: Case) => {
  const bot = file.bots[c.bot];
  if (!bot) throw new Error(`Case ${c.id} names no bot "${c.bot}".`);
  const listed = spaceOf(c).definitions.filter(({ definition }) =>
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
};

function answer(c: Case): Promise<Turn> {
  return actualTurn(via, {
    system: systemOf(c),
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
    const score = scoreRun(turn, c.expect);
    return [check(`${c.expect.kind} expected`, score.right, score.note)];
  },
  show: (turn) => turnLine(turn),
});
