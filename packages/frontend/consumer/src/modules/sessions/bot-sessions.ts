import type { SessionEntity } from './session.entity';
import { type SessionDotTone, sessionDotOf } from './session-state-word';

/** What needs the reader first, then what moves, then what rests. */
const ORDER: Record<SessionDotTone, number> = {
  waiting: 0,
  failed: 0,
  running: 1,
  pending: 1,
  ready: 2,
  idle: 3,
  done: 3,
};

/** When anything last happened on the session, as its row says it. */
export function lastMovedAt(session: SessionEntity): Date {
  return session.lastActivityAt ?? session.createdAt;
}

/**
 * The sessions a bot started, hidden ones included, as its chat's panel lists
 * them: the ones that need the reader, the ones at work, then the rest, the
 * latest to move first in each.
 */
export function sessionsOfBot(sessions: readonly SessionEntity[], botId: string): SessionEntity[] {
  return sessions
    .filter((session) => session.botId === botId)
    .sort(
      (a, b) =>
        ORDER[sessionDotOf(a)] - ORDER[sessionDotOf(b)] ||
        lastMovedAt(b).getTime() - lastMovedAt(a).getTime(),
    );
}
