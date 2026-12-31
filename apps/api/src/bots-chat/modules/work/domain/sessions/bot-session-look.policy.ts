import { createHash } from 'node:crypto';
import { Duration, Time } from '@oppenheimer/shared/time';

/**
 * The looks at a task a bot handed off (#1342, "babysitting"): what counts
 * as the session moving, when the next look runs, and when a day of nothing
 * new ends them. The wake rules (which states wake, the stall table, the
 * wake's words) stay in `bot-subscription.policy.ts`, whose `checkFor` asks
 * this policy what a look finds.
 */

/**
 * The gaps between the looks at a running task, after the first check:
 * 10, 20, 40, then every 60 minutes while nothing new is seen; any new
 * activity starts them over at 10 (#1342, "babysitting"). A look with
 * nothing new runs no turn at all.
 */
export const BOT_LOOK_GAPS_MS: readonly number[] = [10, 20, 40, 60].map((minutes) =>
  Duration.minutes(minutes).toMilliseconds(),
);

/**
 * How long a followed task may go with nothing new seen before the bot is
 * woken once to tell the person, and the regular looks stop; the task's
 * events still wake it.
 */
export const BOT_QUIET_CEILING_MS = Duration.days(1).toMilliseconds();

/**
 * The highest number a regular check reaches: one every ten minutes for the
 * ceiling's day is far below it. A higher one is a look a bot asked for
 * before `check_in_minutes` was cut (numbered by the minute it was due),
 * still queued: it looks once and stages no other.
 */
const BOT_REGULAR_CHECKS_MAX = 100_000;

/**
 * What the looks at a task carry from one to the next, in the check's job:
 * the session's activity as last seen, since when nothing new was seen,
 * which gap comes next, and when the task was handed off.
 */
export interface LookState {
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
  /** The session's latest task: its number and state. */
  latestTurn: { seq: number; state: string } | null;
}

/**
 * The session's activity as one value two checks compare: it changes when
 * the task or the session's state moves, the agent starts or stops working,
 * or what it reports doing changes; a heartbeat of the same state does not.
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

/** The looks a task handed off now starts with: its activity as seen at the hand-off. */
export function firstLookOf(session: SessionActivity, now: number): LookState {
  return { seen: activityMarkOf(session), since: now, step: -1, handedOffAt: now };
}

/** What a check found of the session against the last one: whether it moved, and how long it has been quiet. */
export interface LookReading {
  /** The session's activity now (`activityMarkOf`). */
  mark: string;
  changed: boolean;
  quietMs: number;
}

/** The session read at a check against the looks so far; a check with none (queued before them) sees it moved. */
export function readLook(previous: LookState | null, mark: string, now: number): LookReading {
  const changed = previous === null || previous.seen !== mark;
  if (changed || !previous) return { mark, changed, quietMs: 0 };
  const quiet = Time.fromEpochMilliseconds(now).since(Time.fromEpochMilliseconds(previous.since));
  return { mark, changed, quietMs: quiet.toMilliseconds() };
}

/**
 * The looks after this check, and when the next one runs: back to the
 * first gap when the session moved, else one gap further, up to the last.
 */
export function nextLookOf(
  previous: LookState | null,
  mark: string,
  now: number,
): { look: LookState; delayMs: number } {
  const { changed } = readLook(previous, mark, now);
  const last = BOT_LOOK_GAPS_MS.length - 1;
  const step = changed ? 0 : Math.min((previous?.step ?? -1) + 1, last);
  const look: LookState = {
    seen: mark,
    since: changed || !previous ? now : previous.since,
    step,
    handedOffAt: previous?.handedOffAt ?? now,
  };
  return { look, delayMs: BOT_LOOK_GAPS_MS[step] as number };
}

/** The looks a check's job carries, read back; one queued before they rode the job, or unreadable, carries none. */
export function lookStateOf(value: unknown): LookState | null {
  if (typeof value !== 'object' || value === null) return null;
  const { seen, since, step, handedOffAt } = value as Record<string, unknown>;
  const numbers = [since, step, handedOffAt].every((n) => Number.isFinite(n));
  return typeof seen === 'string' && numbers
    ? { seen, since: since as number, step: step as number, handedOffAt: handedOffAt as number }
    : null;
}

/** A look's activity as a wake key's part: short, and the same for the same activity. */
export function lookKeyOf(seen: string): string {
  return `seen-${createHash('sha256').update(seen).digest('hex').slice(0, 16)}`;
}

/** Whether a check is one a bot asked for before `check_in_minutes` was cut. */
export function isRequestedCheck(check: number): boolean {
  return check > BOT_REGULAR_CHECKS_MAX;
}

/** What a look finds of a running task that is not stuck: a move since the last look, or a day with nothing new. */
export type LookFinding =
  | {
      kind: 'progress';
      check: number;
      /** The activity the look is for; none on a look the bot asked for. */
      seen?: string;
    }
  | { kind: 'quiet_day' };

/** What the looks owe one check: whether the bot asked for it, and whether a day of nothing new ended them. */
export interface LookTerms {
  asked: boolean;
  ceiling: boolean;
  /** Whether another look is owed after this one. */
  next: boolean;
}

/** The terms of check number `check`, as the session reads now. */
export function lookTermsOf(check: number, look: LookReading): LookTerms {
  const asked = isRequestedCheck(check);
  // A day with nothing new ends the looks whatever the task waits on.
  const ceiling = look.quietMs >= BOT_QUIET_CEILING_MS;
  return { asked, ceiling, next: !asked && !ceiling };
}

/**
 * What a look finds of a running task that is not stuck, or null when it
 * finds nothing and runs no turn: a look the bot asked for (before
 * `check_in_minutes` was cut) looks once, moved or not; a day of nothing new
 * wakes once and ends the looks; else only a move since the last look wakes.
 */
export function lookFindingOf(
  check: number,
  look: LookReading,
  terms: LookTerms,
): LookFinding | null {
  if (terms.asked) return { kind: 'progress', check };
  if (terms.ceiling) return { kind: 'quiet_day' };
  if (!look.changed) return null;
  return { kind: 'progress', check, seen: look.mark };
}
