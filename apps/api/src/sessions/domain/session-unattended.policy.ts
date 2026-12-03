import { unattendedOccurrenceKey } from '@oppenheimer/shared/sessions';
import { sessionGroup } from './session-group.policy';
import type { SessionFold } from './session-state.policy';

/**
 * A live session that has sat quiet past the deployment's unattended
 * threshold (`SESSION_UNATTENDED_AFTER_MINUTES`): what the Inbox lists as
 * needing to be moved forward, with a stable occurrence key per quiet period
 * so Done and Snooze marks stay scoped to it.
 */
export interface SessionUnattended {
  key: string;
  since: Date;
  /** The threshold it crossed, so a client says the number the deployment uses. */
  afterMinutes: number;
}

/** A live session's current quiet period: when it began and the activity epoch it belongs to. */
export interface SessionQuietPeriod {
  since: Date;
  activitySeq: number;
}

/** When an idle session will cross the unattended threshold, and the activity epoch it belongs to. */
export interface SessionIdleDue {
  at: Date;
  activitySeq: number;
}

/**
 * Whether the session is open, live, not closing, and sitting quietly rather
 * than working or waiting on the person. Includes agents whose screen manifest
 * cannot tell `working` from `idle` (`unknown`), and cloud sessions without a
 * recorded turn end; excludes stopped, starting, failed, closing, resolved,
 * working, and blocked (confirmed or debouncing) sessions.
 */
export function isSessionIdleEligible(fold: SessionFold, now: Date = new Date()): boolean {
  if (fold.state !== 'open' || fold.stoppedAt !== null || fold.closeRequest !== null) {
    return false;
  }
  if (fold.lastObservedState === 'working' || fold.lastObservedState === 'blocked') {
    return false;
  }
  const group = sessionGroup(fold, now);
  return group === 'idle' || group === 'ready-for-review';
}

/**
 * The quiet period an idle-eligible session is in, or null. Independent of the
 * threshold, so the aggregate decides when a check is owed and the
 * application, which reads the setting, decides when it runs.
 */
export function sessionQuietPeriod(
  fold: SessionFold,
  now: Date = new Date(),
): SessionQuietPeriod | null {
  if (
    !isSessionIdleEligible(fold, now) ||
    fold.lastActivityAt === null ||
    fold.lastActivitySeq === null
  ) {
    return null;
  }
  return { since: fold.lastActivityAt, activitySeq: fold.lastActivitySeq };
}

/**
 * Whether this session is unattended right now, or null. Computed purely from
 * the folded row and the threshold, so every read and every client (console,
 * mobile, extension, CLI) agrees with zero client-side guesswork.
 */
export function sessionUnattended(
  sessionId: string,
  fold: SessionFold,
  afterMinutes: number,
  now: Date = new Date(),
): SessionUnattended | null {
  if (!isSessionIdleEligible(fold, now) || fold.lastActivityAt === null) return null;
  if (now.getTime() - fold.lastActivityAt.getTime() < afterMinutes * 60_000) return null;
  return {
    key: unattendedOccurrenceKey(sessionId, fold.lastActivitySeq, fold.reportHash),
    since: fold.lastActivityAt,
    afterMinutes,
  };
}

/**
 * When to check this session for crossing `afterMinutes` of quiet, or null
 * when it is not sitting in an idle-eligible state.
 */
export function sessionIdleCheckAt(
  fold: SessionFold,
  afterMinutes: number,
  now: Date = new Date(),
): SessionIdleDue | null {
  const quiet = sessionQuietPeriod(fold, now);
  if (quiet === null) return null;
  return idleCheckDueAt(quiet.since, afterMinutes, quiet.activitySeq);
}

/** Extra buffer when rescheduling after DB-ahead-of-worker clock skew. */
const CLOCK_SKEW_BUFFER_MS = 1_000;
/**
 * The most a gap before `due` can be and still be read as clock skew. A wider
 * one is a check staged under a lower threshold, which is rescheduled for the
 * current one's due time, not past it.
 */
const MAX_CLOCK_SKEW_MS = 60_000;

/**
 * When to run again a check that ran before `due`. A gap within the skew
 * window means Postgres's clock leads the worker's, so the gap is added on top
 * of `due` and the outbox does not claim the row before this worker's clock
 * also passes it; a wider gap is a threshold raised since the check was
 * staged, rescheduled just past the current due time.
 */
export function idleCheckRetryAt(due: Date, now: Date): Date {
  const remainingMs = due.getTime() - now.getTime();
  const skewMs = remainingMs <= MAX_CLOCK_SKEW_MS ? remainingMs : 0;
  return new Date(due.getTime() + Math.max(skewMs, CLOCK_SKEW_BUFFER_MS) + CLOCK_SKEW_BUFFER_MS);
}

/** The moment a quiet period that began at `since` crosses `afterMinutes`. */
export function idleCheckDueAt(
  since: Date,
  afterMinutes: number,
  activitySeq: number,
): SessionIdleDue {
  return { at: new Date(since.getTime() + afterMinutes * 60_000), activitySeq };
}
