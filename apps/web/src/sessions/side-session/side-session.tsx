import { QueryState } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { SessionPane } from '../session-pane/session-pane';
import { SessionSkeleton } from '../session-pane/session-pane-skeleton';
import { SessionTerminal } from '../session-terminal/session-terminal';
import { SideSessionStatus } from './side-session-status';

/**
 * Another session, on any host, in the side pane beside this one: the same
 * pane its own page draws, without its bar. Its status line keeps the link's
 * state and the view switch (`SideSessionStatus`); Share is
 * its own page's. It has no side pane of its own: that is offered only with
 * a bar. `readOnOpen` false leaves its finished turn unread (an Inbox card,
 * which that unread turn is what lists).
 */
export function SideSession({
  sessionId,
  readOnOpen,
}: {
  sessionId: string;
  readOnOpen?: boolean;
}) {
  const { t } = useTranslation();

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
            <SessionTerminal
              sessionId={session.id}
              agent={session.agent}
              hostId={session.hostId ?? ''}
              statusItems={<SideSessionStatus reading={reading} />}
              reading={reading}
            />
          )}
        />
      </QueryState.Data>
    </QueryState>
  );
}
