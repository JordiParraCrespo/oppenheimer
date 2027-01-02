import type { SessionId } from '@oppenheimer/shared';
import { unattendedOccurrenceKey } from '@oppenheimer/shared/sessions';
import { Duration, Time } from '@oppenheimer/shared/time';
import type { SessionFold } from '../session-state.policy';

/**
 * An open session that has sat quiet past the deployment's unattended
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
 * Whether the session can be unattended: every session that is still open in
 * the workspace, whatever it is doing (idle, done, unknown, blocked on the
 * person, stopped, failed, a launch that never became ready), except one
 * whose agent is working (it is moving), one being closed, and one already
 * resolved. Every open session is either moving or should be closed; the
 * person's mute, read per caller, is the one way to keep one quietly.
 */
export function isSessionIdleEligible(fold: SessionFold): boolean {
  if (fold.state === 'resolved' || fold.closeRequest !== null) return false;
  return !isSessionMoving(fold);
}

/**
 * An agent the screen last saw working, on a session still running it. A
 * stopped or failed session keeps its last observation, which no longer says
 * anything about a process that has ended.
 */
function isSessionMoving(fold: SessionFold): boolean {
  return fold.state !== 'failed' && fold.stoppedAt === null && fold.lastObservedState === 'working';
}

/**
 * The quiet period an idle-eligible session is in, or null. Independent of the
 * threshold, so the aggregate decides when a check is owed and the
 * application, which reads the setting, decides when it runs.
 */
export function sessionQuietPeriod(fold: SessionFold): SessionQuietPeriod | null {
  if (
    !isSessionIdleEligible(fold) ||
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
  sessionId: SessionId,
  fold: SessionFold,
  afterMinutes: number,
  now: Date,
): SessionUnattended | null {
  if (!isSessionIdleEligible(fold) || fold.lastActivityAt === null) return null;
  if (
    Time.fromDate(now)
      .since(Time.fromDate(fold.lastActivityAt))
      .compareTo(Duration.minutes(afterMinutes)) < 0
  )
    return null;
  return {
    key: unattendedOccurrenceKey(sessionId, fold.lastActivitySeq, fold.reportHash),
    since: fold.lastActivityAt,
    afterMinutes,
  };
}

/**
 * When to check this session for crossing `afterMinutes` of quiet, or null
 * when it is moving, closing or resolved.
 */
export function sessionIdleCheckAt(fold: SessionFold, afterMinutes: number): SessionIdleDue | null {
  const quiet = sessionQuietPeriod(fold);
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
  const remainingMs = Time.fromDate(due).since(Time.fromDate(now)).toMilliseconds();
  const skewMs = remainingMs <= MAX_CLOCK_SKEW_MS ? remainingMs : 0;
  return Time.fromDate(due)
    .add(Duration.milliseconds(Math.max(skewMs, CLOCK_SKEW_BUFFER_MS)))
    .add(Duration.milliseconds(CLOCK_SKEW_BUFFER_MS))
    .toDate();
}

/** The moment a quiet period that began at `since` crosses `afterMinutes`. */
export function idleCheckDueAt(
  since: Date,
  afterMinutes: number,
  activitySeq: number,
): SessionIdleDue {
  return { at: Time.fromDate(since).add(Duration.minutes(afterMinutes)).toDate(), activitySeq };
}
