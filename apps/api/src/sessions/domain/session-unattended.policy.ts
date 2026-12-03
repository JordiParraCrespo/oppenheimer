import { SESSION_UNATTENDED_AFTER_MS, unattendedOccurrenceKey } from '@oppenheimer/shared/sessions';
import { sessionGroup } from './session-group.policy';
import type { SessionFold } from './session-state.policy';

/**
 * A live session that has sat quiet past {@link SESSION_UNATTENDED_AFTER_MS}:
 * what the Inbox lists as needing to be moved forward, with a stable occurrence
 * key per quiet period so Done and Snooze marks stay scoped to it.
 */
export interface SessionUnattended {
  key: string;
  since: Date;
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
 * Whether this session is unattended right now, or null. Computed purely from
 * the folded row so every read and every client (console, mobile, extension,
 * CLI) agrees with zero client-side guesswork.
 */
export function sessionUnattended(
  sessionId: string,
  fold: SessionFold,
  now: Date = new Date(),
): SessionUnattended | null {
  if (!isSessionIdleEligible(fold, now) || fold.lastActivityAt === null) return null;
  if (now.getTime() - fold.lastActivityAt.getTime() < SESSION_UNATTENDED_AFTER_MS) return null;
  return {
    key: unattendedOccurrenceKey(sessionId, fold.lastActivitySeq, fold.reportHash),
    since: fold.lastActivityAt,
  };
}

/**
 * When to check this session for crossing {@link SESSION_UNATTENDED_AFTER_MS},
 * or null when it is not sitting in an idle-eligible state.
 */
export function sessionIdleCheckAt(
  fold: SessionFold,
  now: Date = new Date(),
): SessionIdleDue | null {
  if (
    !isSessionIdleEligible(fold, now) ||
    fold.lastActivityAt === null ||
    fold.lastActivitySeq === null
  ) {
    return null;
  }
  return {
    at: new Date(fold.lastActivityAt.getTime() + SESSION_UNATTENDED_AFTER_MS),
    activitySeq: fold.lastActivitySeq,
  };
}
