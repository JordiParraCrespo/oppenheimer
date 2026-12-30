import { QueryState } from '@oppenheimer/frontend-web';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { SessionPane } from '../session-pane/session-pane';
import { SessionSkeleton } from '../session-pane/session-pane-skeleton';
import { SessionTerminal } from '../session-terminal/session-terminal';
import { SideSessionStatus } from './side-session-status';
import { SideSessionViews } from './side-session-views';

/**
 * Another session, on any host, in the side pane beside this one: the same
 * pane its own page draws, without its bar. Its status line keeps the link's
 * state and the view switch (`SideSessionStatus`); Share is
 * its own page's. It has no side pane of its own: that is offered only with
 * a bar. `readOnOpen` false leaves its finished turn unread (an Inbox card,
 * which that unread turn is what lists).
 *
 * With `controlsIn` the pane around it has a head: the view switch is drawn
 * there, in that element, and the status line goes while the link holds, so
 * the terminal and the chat run to the pane's foot. It comes back to say the
 * host is away.
 */
export function SideSession({
  sessionId,
  readOnOpen,
  controlsIn,
}: {
  sessionId: string;
  readOnOpen?: boolean;
  /** Where the head around it takes its controls; null while that is not on screen yet. */
  controlsIn?: HTMLElement | null;
}) {
  const { t } = useTranslation();
  const headed = controlsIn !== undefined;

  return (
    <QueryState>
      <QueryState.Pending>
        <SessionSkeleton />
      </QueryState.Pending>
      <QueryState.Error fallback={t('sessions.side.sessionLoadFailed')} />
      <QueryState.Data>
        <SessionPane
          sessionId={sessionId}
          readOnOpen={readOnOpen}
          terminal={(session, reading) => (
            <>
              {controlsIn ? createPortal(<SideSessionViews reading={reading} />, controlsIn) : null}
              <SessionTerminal
                sessionId={session.id}
                agent={session.agent}
                hostId={session.hostId ?? ''}
                statusItems={headed ? null : <SideSessionStatus reading={reading} />}
                showLive={!headed}
                reading={reading}
              />
            </>
          )}
        />
      </QueryState.Data>
    </QueryState>
  );
}

/** `SideSession` as a bot's chat takes it, on every route that draws one: its controls in the chat's own head. */
export function besideSession(sessionId: string, controlsIn: HTMLElement | null): ReactNode {
  return <SideSession sessionId={sessionId} controlsIn={controlsIn} />;
}
