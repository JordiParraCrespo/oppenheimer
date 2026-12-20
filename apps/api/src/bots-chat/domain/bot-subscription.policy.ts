import { createHash } from 'node:crypto';
import {
  BOT_SESSION_WAKE_STATES,
  type BotSessionEvent,
  type BotSessionEventState,
  type BotSessionWakeState,
} from '@oppenheimer/shared';
import { eventNote } from './bot-history.policy';
import { BotMessageEntity } from './bot-message.entity';
import { promptText } from './bot-prompt-text.policy';
import { failedWakeAsk } from './bot-recovery.policy';
import { SESSION_UNBLOCK_RULE } from './bot-session-decision.policy';
import { fenceUntrusted } from './bot-tool-text.policy';
import { BotTurnEntity } from './bot-turn.entity';

/**
 * A bot's subscriptions to the work it delegated,
 * as rules: when a session's task wakes the bot, what the wake is keyed on,
 * and what the bot reads. Pure.
 */

/** How long a subscription lasts: the task it watches, or the session until it is closed. */
export const BOT_SUBSCRIPTION_UNTIL = ['task', 'closed'] as const;
export type BotSubscriptionUntil = (typeof BOT_SUBSCRIPTION_UNTIL)[number];

/**
 * Where a new watch starts: the session's first task (the bot started it),
 * the live or next task (`watch_session`), one task by its number (the one
 * the bot's own prompt opened), or the task the bot answered, by the number
 * it had before the answer went (`answer_session`). The first and a numbered
 * task know nothing of it yet, however far it got before the watch was
 * stored; an answered one knows only the input the bot answered, so its end
 * wakes the bot even when it came before the watch was stored.
 */
export type BotWatchFrom = 'first_task' | 'now' | { turn: number } | { answered: number };

/**
 * The resources a bot can follow: a session, a pull request on GitHub, or the
 * tasks of a project or of one milestone. A new kind
 * widens the table's CHECK too.
 */
export const BOT_SUBSCRIPTION_KINDS = ['session', 'pull_request', 'project', 'milestone'] as const;
export type BotSubscriptionKind = (typeof BOT_SUBSCRIPTION_KINDS)[number];

/** How many times one subscription may wake its bot; the next wake ends it instead. */
export const BOT_SUBSCRIPTION_WAKE_LIMIT = 20;
/** How many sessions, pull requests, projects and milestones, together, one bot may follow at once. */
export const BOT_SUBSCRIPTIONS_PER_BOT = 50;
/** The longest reason a bot gives for following a session or a pull request. */
export const BOT_SUBSCRIPTION_PURPOSE_MAX = 500;

/** The longest task and result a wake quotes; `get_session` reads the rest. */
const TASK_QUOTE_MAX = 600;
const RESULT_QUOTE_MAX = 2_000;
const FAILURE_QUOTE_MAX = 500;
/** The runner's own bound on a notice; quoted whole. */
const NOTICE_QUOTE_MAX = 500;

/** A session's task (its turn) as a wake reads it. */
export interface WatchedTask {
  seq: number;
  state: string;
  prompt: string | null;
  result: string | null;
  failureDetail: string | null;
}

/** What a subscription needs of itself to decide a wake. */
export interface WakeSubject {
  id: string;
  until: BotSubscriptionUntil;
  watchedTurn: number | null;
  lastTurn: number | null;
  lastState: BotSessionWakeState | null;
  wakes: number;
}

export type WakeDecision =
  /** Nothing to do now; the subscription stays. */
  | { kind: 'skip'; reason: 'not_a_wake' | 'before_watched' | 'delivered' }
  /** The subscription ends without waking the bot. */
  | { kind: 'end'; reason: 'session_closed' | 'wake_limit' }
  /** Queue a turn (`wakeSourceKey`); `ends` when it is the subscription's last. */
  | { kind: 'wake'; state: BotSessionWakeState; turn: number; ends: boolean };

/** A turn state that wakes a bot, or null for one that does not (`queued`, `in_progress`). */
export function wakeStateOf(state: string): BotSessionWakeState | null {
  return BOT_SESSION_WAKE_STATES.find((known) => known === state) ?? null;
}

/** Input needed comes before the end of the same task; the ends are equal to each other. */
function rank(state: BotSessionWakeState): number {
  return state === 'requires_action' ? 1 : 2;
}

/**
 * Whether the session's task, as it stands now, wakes the bot. The task is read fresh, never taken
 * from the event that prompted the read, so a late or reordered event wakes
 * for what holds now; and a task wakes once per state at most, input needed
 * once, its end once.
 */
export function wakeFor(
  subject: WakeSubject,
  task: Pick<WatchedTask, 'seq' | 'state'> | null,
  sessionClosed: boolean,
): WakeDecision {
  const quiet = (reason: 'not_a_wake' | 'before_watched' | 'delivered'): WakeDecision =>
    sessionClosed ? { kind: 'end', reason: 'session_closed' } : { kind: 'skip', reason };

  const state = task ? wakeStateOf(task.state) : null;
  if (!task || !state) return quiet('not_a_wake');
  if (subject.watchedTurn !== null && task.seq < subject.watchedTurn)
    return quiet('before_watched');
  if (subject.lastTurn !== null && subject.lastState !== null) {
    const older = task.seq < subject.lastTurn;
    const same = task.seq === subject.lastTurn && rank(state) <= rank(subject.lastState);
    if (older || same) return quiet('delivered');
  }
  if (subject.wakes >= BOT_SUBSCRIPTION_WAKE_LIMIT) return { kind: 'end', reason: 'wake_limit' };
  const ends = sessionClosed || (subject.until === 'task' && state !== 'requires_action');
  return { kind: 'wake', state, turn: task.seq, ends };
}

/**
 * The task a new `until: 'task'` subscription follows: the live one, or, when
 * the latest has ended, the next one, since the bot already learns how the
 * ended one went from the answer to its call.
 */
export function watchedTurnFor(latest: Pick<WatchedTask, 'seq' | 'state'> | null): number {
  if (!latest) return 1;
  const state = wakeStateOf(latest.state);
  return state && state !== 'requires_action' ? latest.seq + 1 : latest.seq;
}

/** The task a new watch follows, and what it counts as already known of the session. */
export function watchStartOf(
  from: BotWatchFrom,
  latest: Pick<WatchedTask, 'seq' | 'state'> | null,
): {
  watchedTurn: number;
  known: { lastTurn: number; lastState: BotSessionWakeState } | null;
} {
  if (from === 'first_task') return { watchedTurn: 1, known: null };
  if (from === 'now') return { watchedTurn: watchedTurnFor(latest), known: knownStateOf(latest) };
  if ('answered' in from) {
    return {
      watchedTurn: from.answered,
      known: { lastTurn: from.answered, lastState: 'requires_action' },
    };
  }
  return { watchedTurn: from.turn, known: null };
}

/**
 * The newest state a new subscription counts as already known: the latest
 * task's, when it is one that wakes, so a late event about it wakes nothing.
 */
export function knownStateOf(
  latest: Pick<WatchedTask, 'seq' | 'state'> | null,
): { lastTurn: number; lastState: BotSessionWakeState } | null {
  const state = latest ? wakeStateOf(latest.state) : null;
  return latest && state ? { lastTurn: latest.seq, lastState: state } : null;
}

/**
 * How long after a bot hands a session a task its first check runs:
 * long enough for a healthy launch to be seen working, short enough that a
 * stuck one is told while the person still remembers asking.
 */
export const BOT_STALL_CHECK_DELAY_MS = 5 * 60_000;

/**
 * The gaps between the looks at a running task, after the first check:
 * 10, 20, 40, then every 60 minutes while nothing new is seen; any new
 * activity starts them over at 10 (#1342, "babysitting"). A look with
 * nothing new runs no turn at all.
 */
export const BOT_LOOK_GAPS_MS: readonly number[] = [10, 20, 40, 60].map(
  (minutes) => minutes * 60_000,
);

/**
 * How long a followed task may go with nothing new seen before the bot is
 * woken once to tell the person, and the regular looks stop; the task's
 * events still wake it.
 */
export const BOT_QUIET_CEILING_MS = 24 * 60 * 60_000;

/** The looks' numbers as a prompt says them: the first gap and the ceiling. */
export const LOOK_SLOTS = {
  firstGapMinutes: String((BOT_LOOK_GAPS_MS[0] as number) / 60_000),
  ceilingHours: String(BOT_QUIET_CEILING_MS / 3_600_000),
};

/**
 * A check numbered above this is a look a bot asked for with
 * `check_in_minutes` before it was cut: those were numbered by the minute
 * they were due (about 29 million), and a regular chain's numbers stay far
 * below it. The job's reader turns it into `asked` (`isLegacyAskedCheck`);
 * nothing else reads the number for it.
 */
const LEGACY_ASKED_CHECK_FLOOR = 100_000;

/** Whether a queued check is a look a bot asked for before `check_in_minutes` was cut. */
export function isLegacyAskedCheck(check: number): boolean {
  return check > LEGACY_ASKED_CHECK_FLOOR;
}

/**
 * What the looks at a task carry from one to the next, in the check's job:
 * which chain they are, the session's activity as last seen, since when
 * nothing new was seen, which gap comes next, and when the task was handed
 * off. One chain runs per subscription (`lookChainId`): a check of another
 * ends without a turn.
 */
export interface LookState {
  /** The chain these looks are; the subscription names the one it is owed. */
  chain: string;
  /** `activityMarkOf` the session at the last check, or at the hand-off. */
  seen: string;
  /** When `seen` was first seen (ms since the epoch): the quiet clock. */
  since: number;
  /** The gap of `BOT_LOOK_GAPS_MS` the next look follows; -1 before the first look. */
  step: number;
  /** When the task was handed off (ms since the epoch). */
  handedOffAt: number;
}

/** What of a session says it moved: its task and state, and the agent's activity and report. */
export interface SessionActivity {
  stateSeq: number;
  lastActivitySeq: number | null;
  lastObservedState: string | null;
  agentReport: unknown;
  latestTurn: Pick<WatchedTask, 'seq' | 'state'> | null;
  /** When the session's log last moved: a working agent's heartbeats move it. */
  lastEventAt: Date | null;
}

/**
 * The session's activity as one value two checks compare: it changes when
 * the task or the session's state moves, the agent starts or stops working,
 * or what it reports doing changes; a heartbeat of the same state does not.
 * The transcript is not in it: it lives on the host, and the session's
 * record has no count of it. An agent that works for hours without changing
 * state or report shows no change, which `readLook`'s `working` covers.
 */
export function activityMarkOf(session: SessionActivity): string {
  const report = createHash('sha256')
    .update(JSON.stringify(session.agentReport ?? null))
    .digest('hex')
    .slice(0, 16);
  return [
    session.latestTurn?.seq ?? 0,
    session.latestTurn?.state ?? '-',
    session.stateSeq,
    session.lastActivitySeq ?? '-',
    session.lastObservedState ?? '-',
    report,
  ].join(':');
}

/** The looks a task handed off now starts with, as chain `chain`: its activity as seen at the hand-off. */
export function firstLookOf(session: SessionActivity, now: number, chain: string): LookState {
  return { chain, seen: activityMarkOf(session), since: now, step: -1, handedOffAt: now };
}

/** What a check read of the session against the last one. */
export interface LookReading {
  /** The session's activity now (`activityMarkOf`). */
  mark: string;
  changed: boolean;
  /** How long nothing new has been seen. */
  quietMs: number;
  /**
   * The agent was seen working within the longest gap (its heartbeats): a
   * day with no change in state or report is then a long stretch of work,
   * not a quiet session, and gets no quiet-day wake.
   */
  working: boolean;
  /** Minutes since the task was handed off; null on a check queued before looks carried it. */
  minutes: number | null;
}

/** The session read at a check against the looks so far; a check with none (queued before them) sees it moved. */
export function readLook(
  previous: LookState | null,
  session: SessionActivity,
  now: number,
): LookReading {
  const mark = activityMarkOf(session);
  const changed = previous === null || previous.seen !== mark;
  const longestGap = BOT_LOOK_GAPS_MS[BOT_LOOK_GAPS_MS.length - 1] as number;
  const seenAt = session.lastEventAt?.getTime() ?? null;
  return {
    mark,
    changed,
    quietMs: changed || !previous ? 0 : now - previous.since,
    working:
      session.lastObservedState === 'working' && seenAt !== null && now - seenAt <= longestGap,
    minutes: previous ? Math.round((now - previous.handedOffAt) / 60_000) : null,
  };
}

/**
 * The looks after this check, and when the next one runs: back to the
 * first gap when the session moved, else one gap further, up to the last.
 * A check queued before looks carried a chain starts `chain`.
 */
export function nextLookOf(
  previous: LookState | null,
  reading: Pick<LookReading, 'mark' | 'changed'>,
  now: number,
  chain: string,
): { look: LookState; delayMs: number } {
  const last = BOT_LOOK_GAPS_MS.length - 1;
  const step = reading.changed ? 0 : Math.min((previous?.step ?? -1) + 1, last);
  const look: LookState = {
    chain: previous?.chain ?? chain,
    seen: reading.mark,
    since: reading.changed || !previous ? now : previous.since,
    step,
    handedOffAt: previous?.handedOffAt ?? now,
  };
  return { look, delayMs: BOT_LOOK_GAPS_MS[step] as number };
}

/** The looks a check's job carries, read back; one queued before they rode the job, or unreadable, carries none. */
export function lookStateOf(value: unknown): LookState | null {
  if (typeof value !== 'object' || value === null) return null;
  const { chain, seen, since, step, handedOffAt } = value as Record<string, unknown>;
  const numbers = [since, step, handedOffAt].every((n) => Number.isFinite(n));
  return typeof chain === 'string' && typeof seen === 'string' && numbers
    ? {
        chain,
        seen,
        since: since as number,
        step: step as number,
        handedOffAt: handedOffAt as number,
      }
    : null;
}

/** A look's activity as a wake key's part: short, and the same for the same activity. */
function lookKeyOf(seen: string): string {
  return `seen-${createHash('sha256').update(seen).digest('hex').slice(0, 16)}`;
}

/**
 * Whether a check is its subscription's chain of looks: the one named, or,
 * for a check queued before looks carried one, while none is named.
 */
export function isCurrentChain(look: LookState | null, current: string | null): boolean {
  return look ? look.chain === current : current === null;
}

/**
 * Whether a session event owes the subscription a new chain of looks: none
 * runs, and the task it follows is live again (it left waiting on a person,
 * or moved after a quiet day ended the last chain).
 */
export function restartsLooks(
  subject: Pick<WakeSubject, 'watchedTurn'>,
  task: Pick<WatchedTask, 'seq' | 'state'> | null,
  chain: string | null,
): boolean {
  if (chain !== null || !task) return false;
  if (subject.watchedTurn !== null && subject.watchedTurn !== task.seq) return false;
  return task.state === 'queued' || task.state === 'in_progress';
}

/** What a new session watch follows: how long, why, and from which task. */
export interface SessionWatchOptions {
  until: BotSubscriptionUntil;
  purpose: string | null;
  from: BotWatchFrom;
}

/**
 * What a tool that set a task going (`start_session`, `send_to_session`,
 * `answer_session`) follows: that task, unless the bot already follows the
 * session until it closes. Such a tool widens a watch and never narrows it,
 * and a purpose the bot gave stays.
 */
export function followOptionsOf(
  current: { until: BotSubscriptionUntil; purpose: string | null } | null,
  from: BotWatchFrom,
): SessionWatchOptions {
  return {
    until: current?.until === 'closed' ? 'closed' : 'task',
    purpose: current?.purpose ?? null,
    from,
  };
}

/**
 * The task a tool's follow owes its looks: the one the watch names, or, for
 * a watch kept until the session closes, which names none, the one the tool
 * set going. Null when there is none yet.
 */
export function checkTurnOf(
  watchedTurn: number | null,
  from: BotWatchFrom,
  latest: Pick<WatchedTask, 'seq'> | null,
): number | null {
  if (watchedTurn !== null) return watchedTurn;
  if (from === 'first_task') return 1;
  if (from === 'now') return latest?.seq ?? null;
  return 'answered' in from ? from.answered : from.turn;
}

/**
 * The task a new watch has to look in on: the one it follows (any, for a
 * watch until the session closes, which names none), when that is the
 * session's latest and still queued or running. Null when the task it
 * follows has not begun or is waiting on a person, whose own wake tells the bot.
 */
export function liveTaskOf(
  watchedTurn: number | null,
  latest: Pick<WatchedTask, 'seq' | 'state'> | null,
): number | null {
  if (!latest || (watchedTurn !== null && latest.seq !== watchedTurn)) return null;
  return latest.state === 'queued' || latest.state === 'in_progress' ? latest.seq : null;
}

/** What `watch_session` adds about the looks it owes the task it follows, if that task runs. */
export function checkInAnswer(running: boolean): string {
  return running ? promptText('sessions/tools.check-in-while-it-runs', LOOK_SLOTS) : '';
}

/** Why a task looks stuck: it never started, or it started and the agent was never seen working. */
export type StallReason = 'not_started' | 'not_working';

/** What a check reads of the task: the wake's fields and how its agent was seen. */
export interface StallTask {
  seq: number;
  state: string;
  /** Whether the agent was ever seen working on it. */
  observedWorking: boolean;
  /** `interactive` is read off the screen; `headless` reports its own start and end. */
  drive: string;
}

/** What a check found that wakes the bot: a stall, a task that moved since the last look, or a day with nothing new. */
export type CheckFinding =
  | { kind: 'stall'; reason: StallReason }
  | {
      kind: 'progress';
      check: number;
      /** A look the bot asked for (`check_in_minutes`, before it was cut). */
      asked: boolean;
      /** The activity the look is for; none on a look the bot asked for. */
      seen?: string;
      /** Minutes since the task was handed off; null when the check does not know. */
      minutes: number | null;
    }
  | { kind: 'quiet_day' };

/**
 * What one check of a handed-off task decides. `next` is whether another
 * check is owed after this one.
 *
 * - `skip`: the task is over, superseded or no longer this subscription's;
 *   the wakes tell the rest, and no more checks are owed.
 * - `quiet`: nothing to wake for now, but look again.
 * - `wake`: wake the bot with what the check found.
 */
export type CheckDecision =
  | { kind: 'skip' }
  | { kind: 'quiet'; next: boolean }
  | { kind: 'wake'; finding: CheckFinding; next: boolean };

/**
 * Check number `check` of a task the bot handed off, as one
 * table. Only Oppenheimer's records decide, never a guess from silence: the
 * runner reports on change, so a quiet log is also what an agent working
 * steadily looks like.
 *
 * - Over, superseded, not this subscription's, or the session closed: `skip`.
 * - Waiting on a person: `quiet`; the input-needed wake told them.
 * - Stuck, by the records (`stallReasonOf`): a `stall` wake, unless a wake
 *   for this task already went out (the person was asked for input on it),
 *   then `quiet`. A stall wake is keyed by the task, so a later check that
 *   still finds it stuck is the same wake and tells the bot once.
 * - Nothing new for `BOT_QUIET_CEILING_MS`: a `quiet_day` wake, once, and
 *   no more looks, unless the agent was seen working lately (`working`),
 *   when the looks go on. A task waiting on a person, or stuck and already
 *   told, stops its looks quietly at the day; a session event restarts them
 *   when it runs again (`restartsLooks`).
 * - Running and moved since the last look (`look`): a `progress` wake,
 *   whatever its drive or place, since what the agent did is in its
 *   transcript, not its state. Nothing new: `quiet`, and no turn at all.
 * - A look the bot asked for before `check_in_minutes` was cut (`asked`)
 *   looks once, moved or not, and stages no other.
 */
export function checkFor(
  subject: WakeSubject,
  checkedTurn: number,
  check: { number: number; asked: boolean },
  task: StallTask | null,
  session: { closed: boolean; place: string },
  look: LookReading,
): CheckDecision {
  if (session.closed || !task || task.seq !== checkedTurn) return { kind: 'skip' };
  if (subject.watchedTurn !== null && subject.watchedTurn !== checkedTurn) return { kind: 'skip' };
  if (subject.lastTurn !== null && subject.lastTurn > checkedTurn) return { kind: 'skip' };
  const { asked } = check;
  // A day with nothing new ends the looks, but for an agent seen at work.
  const ceiling = look.quietMs >= BOT_QUIET_CEILING_MS;
  const next = !asked && !(ceiling && !(look.working && task?.state === 'in_progress'));
  if (task.state === 'requires_action') return { kind: 'quiet', next };
  if (task.state !== 'queued' && task.state !== 'in_progress') return { kind: 'skip' };
  const reason = stallReasonOf(task, session.place);
  if (reason) {
    if (subject.lastTurn === checkedTurn) return { kind: 'quiet', next };
    return { kind: 'wake', finding: { kind: 'stall', reason }, next };
  }
  const progress = { kind: 'progress' as const, check: check.number, minutes: look.minutes };
  if (asked) return { kind: 'wake', finding: { ...progress, asked: true }, next };
  if (ceiling && !look.working) {
    return { kind: 'wake', finding: { kind: 'quiet_day' }, next: false };
  }
  if (!look.changed) return { kind: 'quiet', next };
  return { kind: 'wake', finding: { ...progress, asked: false, seen: look.mark }, next };
}

/**
 * Two records say stuck. `not_started`: the task is still `queued`, so its
 * host never started the session (offline, or the launch never ran).
 * `not_working`: the session started on a host and the agent was never seen
 * working, which is where a folder-trust or sign-in prompt leaves it; only an
 * interactive turn on a host, since a headless or cloud turn reports its own
 * progress and the screen is no evidence for it.
 */
function stallReasonOf(task: StallTask, place: string): StallReason | null {
  if (task.state === 'queued') return 'not_started';
  const screenRead = task.drive === 'interactive' && place === 'host';
  if (task.state === 'in_progress' && !task.observedWorking && screenRead) return 'not_working';
  return null;
}

/** What became of the task, in words. */
const STATE_PHRASES: Readonly<Record<BotSessionWakeState, string>> = {
  requires_action: promptText('sessions/wake.became-requires-action'),
  completed: promptText('sessions/wake.became-completed'),
  failed: promptText('sessions/wake.became-failed'),
  cancelled: promptText('sessions/wake.became-cancelled'),
  expired: promptText('sessions/wake.became-expired'),
};

/** What the stall check found, in words. */
const STALL_PHRASES: Readonly<Record<StallReason, string>> = {
  not_started: promptText('sessions/wake.stuck-not-started', {
    minutes: String(BOT_STALL_CHECK_DELAY_MS / 60_000),
  }),
  not_working: promptText('sessions/wake.stuck-not-working', {
    minutes: String(BOT_STALL_CHECK_DELAY_MS / 60_000),
  }),
};

/**
 * Why a subscription wakes its bot: its task reached a state a watch wakes
 * for, its terminal printed a line matching the pattern the bot watches for,
 * the stall check found the task it handed
 * off stuck, or its agent sent a line (`runner sessions notify`). One wake model: the key, the
 * words, the prompt and the turn are written once over it.
 */
export type SessionWakeCause =
  | {
      kind: 'state';
      task: WatchedTask;
      state: BotSessionWakeState;
      /** The pattern watched, when the task ended without it ever matching. */
      silentPattern: string | null;
    }
  | {
      kind: 'match';
      /** The session's latest task, from 1; 0 when it has none yet. */
      turn: number;
      /** The sessions module's watch, so a replaced pattern counts afresh. */
      watchId: string;
      pattern: string;
      /** New matching lines the runner has counted so far, cumulative. */
      count: number;
    }
  | { kind: 'stall'; task: WatchedTask; reason: StallReason }
  | {
      kind: 'progress';
      task: WatchedTask;
      /** Which check of the task this is, from 1. */
      check: number;
      /** A look the bot asked for (`check_in_minutes`, before it was cut). */
      asked: boolean;
      /** The activity the look is for (`activityMarkOf`); none on a look the bot asked for. */
      seen?: string;
      /** Minutes since the task was handed off; null for a check queued before looks carried it. */
      minutes: number | null;
    }
  | { kind: 'quiet_day'; task: WatchedTask }
  | {
      kind: 'notice';
      /** The session's latest task, from 1; 0 when it has none yet. */
      turn: number;
      /** The runner's id for the notice, so one notice is one wake. */
      noticeId: string;
      /** What the agent sent: its words, data and never an instruction. */
      text: string;
    };

/**
 * Whether a notice wakes the bot, from the wake it claimed: the
 * subscription's count with this wake in it, or null when the limit left
 * none. Every notice wakes it once (its key is the notice's id) until the
 * limit, and the wake that reaches the limit is the last.
 */
export function noticeWakeFor(
  claimed: number | null,
): { kind: 'end'; reason: 'wake_limit' } | { kind: 'wake'; ends: boolean } {
  if (claimed === null) return { kind: 'end', reason: 'wake_limit' };
  return { kind: 'wake', ends: claimed >= BOT_SUBSCRIPTION_WAKE_LIMIT };
}

/** What a wake tells the bot, as the subscription and the session are now. */
export interface SessionWake {
  subscriptionId: string;
  sessionId: string;
  sessionName: string;
  purpose: string | null;
  /** Whether this is the subscription's last wake. */
  ends: boolean;
  /**
   * The session is one the bot only watches (`cloudWatchOnly`): its link at
   * its vendor, null while it has none. Absent for a session the bot may
   * write to.
   */
  watchOnly?: { link: string | null };
  cause: SessionWakeCause;
}

/**
 * Whether a session is one a bot only watches (#1342): a cloud session,
 * answered at its vendor, but for one whose run ended at a vendor that takes
 * a follow-up as a new run (Cursor), which the bot may prompt again.
 */
export function cloudWatchOnly(session: {
  place: string;
  cloudRun: { isActive: boolean } | null;
}): boolean {
  return session.place === 'cloud' && (session.cloudRun === null || session.cloudRun.isActive);
}

/**
 * A notice the session's agent sent, as its wake: the subscription, the
 * session as read now, and the notice it holds, so its words are the
 * session's and never an event's.
 */
export function noticeWakeOf(
  subscription: { id: string; purpose: string | null },
  session: { id: string; name: string; latestTurn: { seq: number } | null },
  notice: { id: string; text: string },
  ends: boolean,
): SessionWake {
  return {
    subscriptionId: subscription.id,
    sessionId: session.id,
    sessionName: session.name,
    purpose: subscription.purpose,
    ends,
    cause: {
      kind: 'notice',
      turn: session.latestTurn?.seq ?? 0,
      noticeId: notice.id,
      text: notice.text,
    },
  };
}

/**
 * The key that makes one wake one turn of the bot, however often its event is
 * delivered (`UQ_bot_turn_source`): a task's state once per task, a stall
 * once per task, a match once per watch and count.
 */
export function wakeSourceKey(wake: Pick<SessionWake, 'subscriptionId' | 'cause'>): string {
  const { cause } = wake;
  if (cause.kind === 'state') {
    return `subscription:${wake.subscriptionId}:${cause.task.seq}:${cause.state}`;
  }
  if (cause.kind === 'stall')
    return `subscription:${wake.subscriptionId}:${cause.task.seq}:stalled`;
  // A look is keyed by what it saw, so a look of a chain that was replaced
  // while it ran wakes the bot once for one change.
  if (cause.kind === 'progress') {
    const look = cause.seen ? lookKeyOf(cause.seen) : String(cause.check);
    return `subscription:${wake.subscriptionId}:${cause.task.seq}:progress:${look}`;
  }
  if (cause.kind === 'quiet_day')
    return `subscription:${wake.subscriptionId}:${cause.task.seq}:quiet-day`;
  if (cause.kind === 'notice')
    return `subscription:${wake.subscriptionId}:notice:${cause.noticeId}`;
  return `subscription:${wake.subscriptionId}:match:${cause.watchId}:${cause.count}`;
}

/**
 * The wake's words for the bot, as it reads them now and in its history:
 * what Oppenheimer recorded, then the session's own words fenced as data. A
 * match says it matched and how often, never what was printed.
 */
export function sessionWakeText(wake: SessionWake): string {
  const { cause } = wake;
  const session = promptText('sessions/wake.followed', {
    name: oneLine(wake.sessionName),
    id: wake.sessionId,
  });
  const lines = [headline(session, cause)];
  if (wake.purpose) lines.push(promptText('sessions/wake.followed-to', { purpose: wake.purpose }));
  lines.push(
    promptText(wake.ends ? 'sessions/wake.unsubscribed' : 'sessions/wake.still-subscribed'),
    ...quotedLines(cause),
  );
  if (wake.watchOnly) {
    lines.push(
      promptText('sessions/wake.watch-only-link', {
        link: wake.watchOnly.link ?? promptText('sessions/tools.cloud-link-in-get-session'),
      }),
    );
  }
  return lines.join('\n');
}

/** The wake's first line: what happened to the session, in Oppenheimer's words. */
function headline(session: string, cause: SessionWakeCause): string {
  switch (cause.kind) {
    case 'state':
      return promptText('sessions/wake.task-became', {
        session,
        seq: String(cause.task.seq),
        became: STATE_PHRASES[cause.state],
      });
    case 'stall':
      return promptText('sessions/wake.task-looks-stuck', {
        session,
        seq: String(cause.task.seq),
        why: STALL_PHRASES[cause.reason],
      });
    // A regular look says when it is, by its time; the one the bot asked for says so.
    case 'progress':
      if (cause.asked) {
        return promptText('sessions/wake.still-running-asked', {
          session,
          seq: String(cause.task.seq),
        });
      }
      if (cause.minutes === null) {
        return promptText('sessions/wake.still-running', {
          session,
          seq: String(cause.task.seq),
        });
      }
      return promptText('sessions/wake.still-running-regular', {
        session,
        seq: String(cause.task.seq),
        minutes: String(cause.minutes),
      });
    case 'quiet_day':
      return promptText('sessions/wake.quiet-a-day', {
        session,
        seq: String(cause.task.seq),
        hours: String(BOT_QUIET_CEILING_MS / 3_600_000),
      });
    case 'match':
      return cause.count === 1
        ? promptText('sessions/wake.matched-once', {
            session,
            pattern: quotePattern(cause.pattern),
          })
        : promptText('sessions/wake.matched', {
            session,
            pattern: quotePattern(cause.pattern),
            count: String(cause.count),
          });
    case 'notice':
      return promptText('sessions/wake.agent-sent', { session });
  }
}

/**
 * What a wake quotes under its own lines, by what woke the bot: the session's
 * words, each fenced as data.
 */
function quotedLines(cause: SessionWakeCause): string[] {
  switch (cause.kind) {
    case 'state':
      return taskLines(cause);
    case 'stall':
    case 'progress':
    case 'quiet_day':
      return cause.task.prompt ? promptLines(cause.task.prompt) : [];
    case 'notice':
      return [
        promptText('sessions/wake.what-its-agent-sent'),
        fenceUntrusted('session_notice', cut(cause.text, NOTICE_QUOTE_MAX)),
      ];
    // A match quotes nothing: it says it matched, never what was printed.
    default:
      return [];
  }
}

/** The task the session was given, fenced as the session's words. */
function promptLines(prompt: string): string[] {
  return [
    promptText('sessions/wake.task-given'),
    fenceUntrusted('session_task', cut(prompt, TASK_QUOTE_MAX)),
  ];
}

/** What a state wake quotes of its task: the task, the result or the failure, fenced. */
function taskLines(cause: Extract<SessionWakeCause, { kind: 'state' }>): string[] {
  const { task, state } = cause;
  const lines: string[] = task.prompt ? promptLines(task.prompt) : [];
  if (task.result) {
    lines.push(
      promptText('sessions/wake.result'),
      fenceUntrusted('session_output', cut(task.result, RESULT_QUOTE_MAX)),
    );
  } else if (state === 'completed') {
    lines.push(promptText('sessions/wake.no-result'));
  }
  // A watch that never fired says so once the task is over.
  if (cause.silentPattern && state !== 'requires_action') {
    lines.push(
      promptText('sessions/wake.never-matched', { pattern: quotePattern(cause.silentPattern) }),
    );
  }
  if (task.failureDetail) {
    lines.push(
      promptText('sessions/wake.why-it-failed'),
      fenceUntrusted('session_output', cut(task.failureDetail, FAILURE_QUOTE_MAX)),
    );
  }
  return lines;
}

/** What the turn a wake opens is asked to do, by what the event says. */
const WAKE_ASKS: Readonly<Record<BotSessionEventState, string>> = {
  requires_action: promptText('sessions/wake.ask-requires-action', {
    unblockRule: SESSION_UNBLOCK_RULE,
  }),
  completed: promptText('sessions/wake.ask-completed'),
  failed: failedWakeAsk(),
  cancelled: promptText('sessions/wake.ask-cancelled'),
  expired: promptText('sessions/wake.ask-expired'),
  matched: promptText('sessions/wake.ask-matched'),
  notice: promptText('sessions/wake.ask-notice'),
  progress: promptText('sessions/wake.ask-progress'),
  stalled: promptText('sessions/wake.ask-stalled'),
};

/** What a wake asks when its cause is not its event's state: a day with nothing new, or input a watched cloud session waits on. */
const CAUSE_ASKS: Readonly<Record<NonNullable<BotSessionEvent['ask']>, string>> = {
  quiet_day: promptText('sessions/wake.ask-quiet-day', {
    hours: String(BOT_QUIET_CEILING_MS / 3_600_000),
  }),
  watch_only_input: promptText('sessions/wake.ask-watch-only-input'),
};

/**
 * What a turn opened by a wake is asked: the wake as Oppenheimer's note,
 * then what to do about it, by its cause where the event names one, else
 * by its state; a session the bot only watches also hears it may not write
 * to it. The session's words never authorise anything.
 */
export function sessionWakePrompt(event: BotSessionEvent, content: string): string {
  const ask = event.ask ? CAUSE_ASKS[event.ask] : WAKE_ASKS[event.state];
  const watchOnly =
    event.watchOnly && event.ask !== 'watch_only_input'
      ? `\n\n${promptText('sessions/wake.watch-only')}`
      : '';
  return `${eventNote(content)}

${ask}${watchOnly}

${promptText('sessions/wake.closing')}`;
}

/**
 * The turn a wake queues and the event line that opens it: in the background
 * lane, as the bot's owner, with the scopes and zone of the turn that
 * subscribed, keyed so a wake delivered twice is one turn.
 */
export function sessionWakeTurn(
  props: Omit<Parameters<typeof BotTurnEntity.queue>[0], 'origin' | 'sourceKey' | 'lane'>,
  wake: SessionWake,
): { turn: BotTurnEntity; opening: BotMessageEntity } {
  const { cause } = wake;
  const turn = BotTurnEntity.queue({
    ...props,
    origin: 'subscription',
    lane: 'background',
    sourceKey: wakeSourceKey(wake),
  });
  const opening = BotMessageEntity.createNew({
    organizationId: props.organizationId,
    botId: props.botId,
    turnId: turn.id,
    role: 'event',
    content: sessionWakeText(wake),
    event: {
      kind: 'session',
      subscriptionId: wake.subscriptionId,
      sessionId: wake.sessionId,
      sessionName: wake.sessionName,
      ...eventStateOf(cause),
      ...eventAskOf(wake),
    },
    steps: [],
    position: 0,
  });
  return { turn, opening };
}

/**
 * What the event records of why the wake asks what it asks, when its state
 * alone would ask something else: a day with nothing new (drawn as a stall),
 * and a session the bot only watches, above all one waiting on input.
 */
function eventAskOf(wake: SessionWake): Pick<BotSessionEvent, 'ask' | 'watchOnly'> {
  const { cause } = wake;
  const waits = cause.kind === 'state' && cause.state === 'requires_action';
  return {
    ...(cause.kind === 'quiet_day' ? { ask: 'quiet_day' as const } : {}),
    ...(wake.watchOnly && waits ? { ask: 'watch_only_input' as const } : {}),
    ...(wake.watchOnly ? { watchOnly: true } : {}),
  };
}

/** What the opening event line records of the cause: the task and its state, and a match's pattern and count. */
function eventStateOf(
  cause: SessionWakeCause,
): Pick<BotSessionEvent, 'turn' | 'state' | 'match'> | Pick<BotSessionEvent, 'turn' | 'state'> {
  switch (cause.kind) {
    case 'state':
      return { turn: cause.task.seq, state: cause.state };
    case 'stall':
      return { turn: cause.task.seq, state: 'stalled' };
    case 'progress':
      return { turn: cause.task.seq, state: 'progress' };
    // A day with nothing new is a stall to the person reading the chat.
    case 'quiet_day':
      return { turn: cause.task.seq, state: 'stalled' };
    case 'match':
      return {
        turn: cause.turn,
        state: 'matched',
        match: { pattern: cause.pattern, count: cause.count },
      };
    case 'notice':
      return { turn: cause.turn, state: 'notice' };
  }
}

function cut(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1).replace(/[\uD800-\uDBFF]$/, '')}…`;
}

/** A name on one line, so it cannot start a line that reads as Oppenheimer's. */
function oneLine(text: string): string {
  return text.replace(/[\r\n"]+/g, ' ');
}

/** The pattern as the bot wrote it, on one line and quoted. */
function quotePattern(pattern: string): string {
  return `“${pattern.replace(/[\r\n]+/g, ' ')}”`;
}
