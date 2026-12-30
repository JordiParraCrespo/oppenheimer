import type { SessionEntity } from '@oppenheimer/frontend-consumer';

/**
 * What a session with no terminal says under its name. A deleted one's
 * worktree went with it, so its copy does not point at the branch; a deleted
 * folder session leaves its folder as it was.
 */
export function closedCopyOf(session: Pick<SessionEntity, 'isResolved' | 'isFolder'>) {
  if (!session.isResolved) return 'sessions.closed.description';
  return session.isFolder ? 'sessions.closed.deletedFolder' : 'sessions.closed.deleted';
}
