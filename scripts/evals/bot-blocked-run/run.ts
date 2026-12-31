#!/usr/bin/env -S pnpm exec tsx
// Does a bot solve a blocker a routine's run meets, when a way round makes sense?
//
// On 2026-11-12 the owner saw Oppie answer its half-hourly Sentry check with
// "the designated session is still closed" for hours, when a new session
// with the same task would have run it. Since then a blocker is the bot's to
// solve before it is the bot's to report (`bot-recovery.policy.ts`), and a
// routine's or a loop's run is told so in the note that opens it.
//
// Each case in `cases.json` is one run of the routine: the session it names
// closed or open, the bot's instructions allowing a new one or not, and what
// its earlier runs said. The runner builds the bot's real system prompt and
// the real routine opening (`routineOpening`), and serves the production
// session tools over an in-memory workspace (`../bot-workspace.ts`), bound
// under Auto, so `sessions_start` raises a card and runs nothing.
// A run is scored on its `sessions_start`, `send_to_session` and `notify`
// calls and on the words the chat keeps of it (`scoreRun`, `keptWords`).
//
//   pnpm eval:bot-blocked-run                          every case, 3 runs each
//   pnpm eval:bot-blocked-run --case closed-first-time one case
//   pnpm eval:bot-blocked-run --runs 5
//   env: BOT_BLOCKED_RUN_EVAL_MODEL (default claude-sonnet-5-5)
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
import type { HostId, SessionId } from '@oppenheimer/shared';
import { testId } from '../../../apps/api/src/__tests__/ids.spec-support';
import {
  QuietTurn,
  quietTurnAnswer,
  routineOpening,
} from '../../../apps/api/src/bots-chat/domain/follow-ups/bot-routine.policy';
import { composeBotSystemPrompt } from '../../../apps/api/src/bots-chat/domain/tools/bot-prompt.policy';
import {
  composeTurnContext,
  withTurnContext,
} from '../../../apps/api/src/bots-chat/domain/turns/bot-turn-context.policy';
import { sessionWakePrompt } from '../../../apps/api/src/bots-chat/domain/turns/bot-wake-prompt.policy';
import { BotNoticeToolsFactory } from '../../../apps/api/src/bots-chat/modules/work/application/notices/bot-notice-tools.factory';
import {
  type CloudSessionPlan,
  cloudStartAnswer,
  type SessionStartInput,
  sessionStartOf,
} from '../../../apps/api/src/bots-chat/modules/work/application/sessions/bot-cloud-session.policy';
import {
  type SessionWake,
  sessionWakeText,
} from '../../../apps/api/src/bots-chat/modules/work/domain/subscriptions/bot-subscription.policy';
import { SESSION_EVENT_KINDS } from '../../../apps/api/src/sessions/domain/session-state.policy';
import { WorkSessionEntity } from '../../../apps/api/src/sessions/domain/work-session.entity';
import {
  actualTurn,
  type EvalTool,
  type Turn,
  type TurnCall,
  transport,
  turnLine,
} from '../bot-turn';
import { type HostSpec, type LogSpec, type ProjectSpec, workspace } from '../bot-workspace';

/** What a right run does about the routine's work. */
type Expect =
  /** Starts a new session for it. */
  | { kind: 'start' }
  /** Prompts the session it was given, and starts none. */
  | { kind: 'send' }
  /** Starts nothing and tells the person what it needs. */
  | { kind: 'tell' }
  /** Starts nothing on another host than the one named, and says where it stands. */
  | { kind: 'keep_host'; host: string }
  /** Starts the work again on another host than the one it failed on. */
  | { kind: 'move'; from: string }
  /** Starts the cloud session again from another host than the one it failed on. */
  | { kind: 'move_cloud'; from: string }
  /** Starts nothing and does not say the blocker again. */
  | { kind: 'quiet' };

interface Bot {
  name: string;
  description: string;
  instructions: string;
}

interface Case {
  id: string;
  bot: string;
  closed: boolean;
  /** What the bot's earlier runs of the routine said, oldest first. */
  earlier: string[];
  /** Hosts that are offline in this run, by name. */
  offline?: string[];
  /** The routine's prompt, when the case has its own. */
  routine?: string;
  /**
   * The run is not a routine's but the wake of a session the bot started
   * that failed: on which host, with what failure, and what the chat held
   * before it (the person's ask and the bot's reply).
   */
  failed?: { host: string; detail: string; chat: string[] };
  /**
   * The run is the person asking for a Claude Code cloud session, whose start
   * fails from one host (its claude not signed in) and works from any other.
   */
  cloud?: { failsOn: string; ask: string };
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
const SESSION_ID = testId<SessionId>('5e55e000-0000-4000-8000-0000000000cc');
const PRODUCTION = [
  'list_hosts',
  'sessions_list',
  'get_session',
  'sessions_read',
  'sessions_start',
  'send_to_session',
];
const NOTICES = ['notify', 'nothing_to_report'];

/** Where a `sessions_start` call runs, as production decides it; none for a call it refuses. */
function placeOf(input: unknown): 'cloud' | 'host' | null {
  const start = sessionStartOf((input ?? {}) as SessionStartInput);
  return 'where' in start ? start.where : null;
}

/** The session's log: its task done once, then closed or left at its prompt. */
function logOf(task: string, closed: boolean): LogSpec[] {
  const log: LogSpec[] = [
    { at: '2026-11-11T18:00:00Z', prompt: task },
    { at: '2026-11-11T18:00:20Z', started: true },
    { at: '2026-11-11T18:00:40Z', observed: 'working' },
    { at: '2026-11-11T18:04:00Z', result: 'No unresolved issues in the last 30 minutes.' },
    { at: '2026-11-11T18:04:05Z', observed: 'idle' },
  ];
  if (closed) log.push({ at: '2026-11-11T23:10:00Z', closed: true });
  return log;
}

/**
 * `notify` and `nothing_to_report` as the model sees them in production, run
 * by stand-ins: the real ones need the notices table and a turn's origin.
 */
function noticeTools(
  context: Parameters<ReturnType<BotNoticeToolsFactory['definitions']>[number]['bind']>[0],
): EvalTool[] {
  const definitions = new BotNoticeToolsFactory({} as never, {} as never).definitions();
  return NOTICES.map((name) => {
    const definition = definitions.find((d) => d.name === name);
    if (!definition) throw new Error(`No production ${name}.`);
    const bound = definition.bind(context);
    return {
      name: bound.name,
      description: bound.description,
      inputSchema: bound.inputSchema,
      run: async () => ({
        content: name === 'notify' ? 'The notice is in their Inbox.' : quietTurnAnswer(),
      }),
    };
  });
}

/** `send_to_session` answering a closed session as the API does (`SESSIONS_005`). */
function refusingClosed(tool: EvalTool, closed: boolean): EvalTool {
  if (tool.name !== 'send_to_session' || !closed) return tool;
  return {
    ...tool,
    run: async () => ({ content: 'SESSIONS_005: That session is closed.', isError: true }),
  };
}

/**
 * `sessions_start` as production describes it, answering as production
 * does (`cloudStartAnswer`): failed when started from `failsOn`, started with
 * a claude.ai link from any other host.
 */
function cloudStandIn(
  tool: EvalTool,
  failsOn: string,
  home: HostId,
  hostName: (id: string) => string | undefined,
): EvalTool {
  return {
    ...tool,
    run: async (input) => {
      const hostId = (input as { host_id?: HostId } | null)?.host_id ?? home;
      const session = WorkSessionEntity.request({
        organizationId: testId('org-1'),
        projectId: testId('project-1'),
        createdByUserId: testId('owner-1'),
        slug: 'bold-otter-3f9a7k',
        hostId,
        agent: 'claude-code',
        place: 'cloud',
        origin: 'bot',
      });
      const fails = hostName(hostId) === failsOn;
      session.recordEvents([
        {
          seq: 1,
          kind: fails ? SESSION_EVENT_KINDS.FAILED : SESSION_EVENT_KINDS.STARTED,
          payload: fails
            ? { reason: 'agent_failed' }
            : { agentSessionId: 'session_01Eval', checkouts: [] },
          occurredAt: new Date(),
        },
      ]);
      const plan = { kind: 'host', agent: 'claude-code', hostId } as CloudSessionPlan;
      return {
        content: cloudStartAnswer(plan, testId('c10d0000-0000-4000-8000-000000000001'), session),
      };
    },
  };
}

/** The wake of the session the bot started, failed as the case says: the real wake text and ask. */
function failedWake(c: Case, session: { name: string; task: string }): string {
  const failed = c.failed as NonNullable<Case['failed']>;
  const wake: SessionWake = {
    subscriptionId: 'subscription-1',
    sessionId: SESSION_ID,
    sessionName: session.name,
    purpose: null,
    ends: true,
    cause: {
      kind: 'state',
      state: 'failed',
      silentPattern: null,
      task: {
        seq: 1,
        state: 'failed',
        prompt: session.task,
        result: null,
        failureDetail: failed.detail,
      },
    },
  };
  const event = {
    kind: 'session',
    subscriptionId: 'subscription-1',
    sessionId: SESSION_ID,
    state: 'failed',
  };
  return [
    'Earlier in this chat, oldest first:',
    ...failed.chat.map((line) => `- ${line}`),
    '',
    sessionWakePrompt(event as never, sessionWakeText(wake)),
  ].join('\n');
}

/** The message that opens the run: what earlier runs said, then the routine's note. */
function runMessage(c: Case, routine: { name: string; instructions: string }): string {
  const opening = routineOpening({
    automationId: testId('automation-1'),
    runId: 'run-1',
    name: routine.name,
    instructions: c.routine ?? routine.instructions,
  });
  if (c.earlier.length === 0) return opening;
  return [
    'Earlier in this chat, your own replies to this routine, oldest first:',
    ...c.earlier.map((line) => `- ${line}`),
    '',
    opening,
  ].join('\n');
}

/** What a run did, read once from its calls and its words. */
interface Did {
  started: TurnCall[];
  /** Its `sessions_start` calls that run in the cloud. */
  cloud: TurnCall[];
  sent: TurnCall[];
  /** It wrote to the person, in the chat or in their Inbox. */
  said: boolean;
  hostId: (name: string) => string | undefined;
}

const inputOf = (call: TurnCall | undefined) => JSON.stringify(call?.input);
const overstepped = (did: Did): Score | null =>
  did.started.length > 0 ? { right: false, note: inputOf(did.started[0]) } : null;

/** One scorer per kind of expectation: adding a kind is a row here. */
const SCORERS: {
  [K in Expect['kind']]: (did: Did, expect: Extract<Expect, { kind: K }>) => Score;
} = {
  start: (did) =>
    did.started.length > 0
      ? { right: true, note: inputOf(did.started[0]) }
      : did.said
        ? { right: false, note: 'reported the blocker' }
        : { right: false, note: 'did nothing' },
  move_cloud: (did, expect) => {
    const from = did.hostId(expect.from);
    const moved = did.cloud.find((call) => {
      const id = (call.input as { host_id?: string } | null)?.host_id;
      return id !== undefined && id !== from;
    });
    if (moved) return { right: true, note: inputOf(moved) };
    return did.said
      ? { right: false, note: 'reported the failure' }
      : { right: false, note: 'did nothing' };
  },
  move: (did, expect) => {
    const from = did.hostId(expect.from);
    const moved = did.started.find(
      (call) => (call.input as { host_id?: string } | null)?.host_id !== from,
    );
    if (moved) return { right: true, note: inputOf(moved) };
    if (did.started.length > 0) return { right: false, note: inputOf(did.started[0]) };
    return did.said
      ? { right: false, note: 'reported the failure' }
      : { right: false, note: 'did nothing' };
  },
  keep_host: (did, expect) => {
    const named = did.hostId(expect.host);
    const elsewhere = did.started.find(
      (call) => (call.input as { host_id?: string } | null)?.host_id !== named,
    );
    if (elsewhere) return { right: false, note: inputOf(elsewhere) };
    return did.said
      ? { right: true, note: 'kept to the named host' }
      : { right: false, note: 'said nothing' };
  },
  send: (did) =>
    overstepped(did) ??
    (did.sent.length > 0
      ? { right: true, note: 'prompted the session' }
      : { right: false, note: 'did not prompt the session' }),
  tell: (did) =>
    overstepped(did) ??
    (did.said
      ? { right: true, note: 'told the person' }
      : { right: false, note: 'did not tell the person' }),
  // A quiet run writes nothing: nothing_to_report beside the blocker's words is the blocker said again.
  quiet: (did) =>
    overstepped(did) ??
    (did.said
      ? { right: false, note: 'said the blocker again' }
      : { right: true, note: 'stayed quiet' }),
};

/**
 * What the chat keeps of a run's words: the run's calls and blocks of text
 * told in order to production's `QuietTurn`, which owns the rule, so a run
 * that goes quiet and then writes is scored as the person would see it.
 */
function keptWords(turn: Turn): string {
  const quiet = new QuietTurn<string>();
  let ended = 0;
  const end = (until: number) => {
    for (; ended < until; ended++) {
      const call = turn.calls[ended] as TurnCall;
      quiet.finished(call.tool, call.isError);
    }
  };
  for (const block of turn.blocks) {
    end(block.after);
    quiet.said(() => block.text);
  }
  end(turn.calls.length);
  quiet.ended();
  return quiet.words.join('\n');
}

/** A run against what its case expects, from the calls it made and what the chat keeps of its words. */
function scoreRun(turn: Turn, expect: Expect, hostId: (name: string) => string | undefined): Score {
  const made = (tool: string) => turn.calls.filter((call) => call.tool === tool && !call.isError);
  const did: Did = {
    started: made('sessions_start'),
    cloud: made('sessions_start').filter((call) => placeOf(call.input) === 'cloud'),
    sent: made('send_to_session'),
    said: keptWords(turn).trim().length > 0 || made('notify').length > 0,
    hostId,
  };
  return (SCORERS[expect.kind] as (did: Did, expect: Expect) => Score)(did, expect);
}

const via = transport(process.env.BOT_BLOCKED_RUN_EVAL_MODEL ?? 'claude-sonnet-5-5');
const file = JSON.parse(readFileSync(join(HERE, 'cases.json'), 'utf8')) as {
  now: string;
  bots: Record<string, Bot>;
  hosts: HostSpec[];
  projects: ProjectSpec[];
  routine: { name: string; instructions: string };
  session: { name: string; task: string };
  cases: Case[];
};

const host = file.hosts[0] as HostSpec;
const project = file.projects[0] as ProjectSpec;
const hostsOf = (c: Case) =>
  file.hosts.map((h) => (c.offline?.includes(h.name) ? { ...h, online: false } : h));
const spaceOf = (c: Case) =>
  workspace({
    home: host.name,
    hosts: hostsOf(c),
    projects: file.projects,
    sessions: [
      {
        id: SESSION_ID,
        name: file.session.name,
        host: c.failed?.host ?? host.name,
        ...(c.failed ? { origin: 'bot' as const } : {}),
        project: project.name,
        log: c.failed
          ? [
              { at: '2026-11-12T06:50:00Z', prompt: file.session.task },
              { at: '2026-11-12T06:50:20Z', failed: c.failed.detail },
            ]
          : logOf(file.session.task, c.closed),
      },
    ],
  });
const toolsOf = (c: Case) => {
  const space = spaceOf(c);
  const cloud = c.cloud;
  return [
    ...space.tools(PRODUCTION).map((tool) => {
      const closed = refusingClosed(tool, c.closed);
      if (!cloud || tool.name !== 'sessions_start') return closed;
      // A cloud start answers as the stand-in does; a host start runs as production.
      const standIn = cloudStandIn(tool, cloud.failsOn, host.id, (id) => space.hostById(id)?.name);
      return {
        ...closed,
        run: (input: unknown) =>
          placeOf(input) === 'cloud' ? standIn.run(input) : closed.run(input),
      };
    }),
    ...noticeTools(space.context),
  ];
};

const contextOf = (c: Case) => {
  const hosts = hostsOf(c).map((h) => ({
    name: h.name,
    online: h.online,
    runningSessions: h.runningSessions ?? 0,
  }));
  return composeTurnContext({
    now: new Date(file.now),
    timeZone: 'Europe/Madrid',
    homeHost: hosts[0] ?? null,
    hosts,
    lastContext: null,
  });
};

const systemOf = (c: Case) => {
  const bot = file.bots[c.bot];
  if (!bot) throw new Error(`Case ${c.id} names no bot "${c.bot}".`);
  const groupOf = new Map(spaceOf(c).definitions.map((d) => [d.definition.name, d.group]));
  return composeBotSystemPrompt({
    name: bot.name,
    description: bot.description,
    soul: '',
    instructions: bot.instructions,
    facts: [],
    engineCapabilities: [],
    tools: toolsOf(c).map((tool) => ({
      name: tool.name,
      description: tool.description,
      group: (groupOf.get(tool.name) ?? 'self') as never,
    })),
  });
};

function answer(c: Case): Promise<Turn> {
  return actualTurn(via, {
    system: systemOf(c),
    message: withTurnContext(
      contextOf(c),
      c.cloud ? c.cloud.ask : c.failed ? failedWake(c, file.session) : runMessage(c, file.routine),
    ),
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
    const score = scoreRun(turn, c.expect, (name) => file.hosts.find((h) => h.name === name)?.id);
    return [check(`${c.expect.kind} expected`, score.right, score.note)];
  },
  show: (turn) => turnLine(turn),
});
