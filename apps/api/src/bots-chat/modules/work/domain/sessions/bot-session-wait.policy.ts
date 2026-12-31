import type { BotSessionWakeState, SessionId } from '@oppenheimer/shared';
import { promptText } from '../../../../domain/tools/bot-prompt-text.policy';
import { wakeStateOf } from '../subscriptions/bot-subscription.policy';

/**
 * A bot's bounded wait on a session inside its turn (from
 * Grok Bot's `Await`):
 * it waits until the session's current task stops for something a watch
 * would wake it for (input needed, finished, failed, stopped, expired), or
 * the session is resolved, or its deadline passes, whichever comes first.
 * It is bounded so a turn does not idle on one session: a longer wait is a
 * watch, which wakes the bot in a turn of its own.
 */

/** The longest one wait may take (#1352: narrowed from 120 seconds). */
export const BOT_SESSION_WAIT_MAX_SECONDS = 60;

/** The shortest wait a call may ask for. */
export const BOT_SESSION_WAIT_MIN_SECONDS = 5;

/** How long a call that names no time waits. */
export const BOT_SESSION_WAIT_DEFAULT_SECONDS = 60;

/** How often a waiting call reads the session again. */
export const BOT_SESSION_WAIT_POLL_MS = 3_000;

/** The waits one turn may make: one; a longer wait is a watch (#1352: narrowed from 3). */
export const BOT_SESSION_WAITS_PER_TURN = 1;

/** What a wait found: settled, and how; or still running when its time ran out. */
export type SessionWaitOutcome =
  | { settled: true; state: BotSessionWakeState | 'resolved'; turnSeq: number | null }
  | { settled: false };

/** Where a session stands, as a wait reads it. */
export interface SessionWaitView {
  resolved: boolean;
  latestTurn: { seq: number; state: string } | null;
}

/** A session as `wait_for_session` reads it: closed or not, and its latest task. */
export function waitViewOf(session: {
  isResolved: boolean;
  latestTurn: { seq: number; state: string } | null;
}): SessionWaitView {
  return { resolved: session.isResolved, latestTurn: session.latestTurn };
}

/** Whether the session has settled: resolved, or its current task in a state a watch wakes for. */
export function sessionWaitOutcome(session: SessionWaitView): SessionWaitOutcome {
  if (session.resolved) {
    return { settled: true, state: 'resolved', turnSeq: session.latestTurn?.seq ?? null };
  }
  const turn = session.latestTurn;
  const state = turn ? wakeStateOf(turn.state) : null;
  return turn && state ? { settled: true, state, turnSeq: turn.seq } : { settled: false };
}

/** The words a wait answers with: what happened, and where to read on. */
export function sessionWaitAnswer(
  sessionId: SessionId,
  outcome: SessionWaitOutcome,
  waitedSeconds: number,
): string {
  if (!outcome.settled) {
    return promptText('sessions/tools.wait-still-working', {
      sessionId,
      waitedSeconds: String(waitedSeconds),
    });
  }
  const what =
    outcome.state === 'resolved'
      ? 'was closed'
      : outcome.state === 'requires_action'
        ? 'needs input'
        : outcome.state === 'completed'
          ? 'finished its task'
          : outcome.state === 'failed'
            ? 'failed its task'
            : outcome.state === 'cancelled'
              ? 'had its task stopped'
              : 'had its task expire before it ran';
  return promptText('sessions/tools.wait-ended', {
    sessionId,
    what,
    waitedSeconds: String(waitedSeconds),
  });
}
