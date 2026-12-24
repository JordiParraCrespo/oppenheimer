import type { SessionEntity } from '@oppenheimer/frontend-consumer';
import type { ReactElement, ReactNode } from 'react';
import type { SessionComeback } from './hooks/use-restart-on-open';
import { closedCopyOf } from './lib/closed-copy';
import { RestartFailure } from './restart-failure';
import { SessionClosed } from './session-closed';

/** What the pane hands a caller that draws a stopped session its own way (a run's). */
export type StoppedSession = {
  name: string;
  branch: string | null;
  restart: () => void;
  restarting: boolean;
};

/**
 * A session with no terminal to attach to: `closed`'s when the caller draws
 * its own, else the session's stopped pane. Resolved is a delete: the worktree
 * went with it, so there is no branch to point at and nothing left to restart.
 * A stopped session still has everything (the worktree, the branch, and the
 * agent's own conversation), so it offers the way back.
 */
export function SessionStopped({
  session,
  comeback,
  newSession,
  closed,
}: {
  session: SessionEntity;
  comeback: SessionComeback;
  /** What New session is a link to: the caller's, which knows the router. */
  newSession: ReactElement;
  closed?: (session: StoppedSession) => ReactNode;
}) {
  const branch = session.isResolved ? null : (session.cwdCheckout?.branch ?? null);
  const restarting = comeback.status.kind === 'restarting';
  if (closed) {
    return closed({ name: session.name, branch, restart: comeback.restart, restarting });
  }
  return (
    <>
      <RestartFailure status={comeback.status} />
      <SessionClosed
        name={session.name}
        copy={closedCopyOf(session)}
        branch={branch}
        newSession={newSession}
        {...(session.isResolved ? {} : { onRestart: comeback.restart, restarting })}
      />
    </>
  );
}
