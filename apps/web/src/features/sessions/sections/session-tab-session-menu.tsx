import { DropdownMenu } from '@oppenheimer/design-system-web';
import type { SessionEntity } from '@oppenheimer/frontend-consumer';
import {
  useMoveSession,
  useProjectsSnapshot,
  useSession,
  useSetSessionHidden,
  useSetSessionsMuted,
} from '@oppenheimer/frontend-consumer/react';
import { notifySuccess } from '@oppenheimer/frontend-web';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SessionMenuContent, type SessionMenuPane } from '../components/session-menu-content';
import { SessionTabCloseItems } from '../components/session-tab-close-items';
import { SessionTabMenu } from '../components/session-tab-menu';
import { useSessionPins } from '../hooks/use-session-pins';
import { useSessionUnread } from '../hooks/use-session-unread';
import type { CloseTabs } from '../lib/open-tabs';
import { type TabMenuPoint, tabMenuAnchor } from '../lib/tab-menu-point';

/**
 * A session tab's right-click menu: the tab's closes, then what the session's
 * sidebar row offers (pin, move, share, notifications and read, hide,
 * delete), making the same writes, so the row and the tab never disagree.
 * The pins are the device's list the sidebar reads too. Rename and Select stay
 * the sidebar's, since both act on the row itself.
 *
 * Until the session has loaded the menu holds only the closes. The delete and
 * share dialogs outlive the menu, so they go up; so does a failed write,
 * which the strip shows where the menu was, since a menu shuts on its pick.
 */
export function SessionTabSessionMenu({
  sessionId,
  open,
  at,
  index,
  count,
  onClose,
  onDismiss,
  onShare,
  onDelete,
  onWrite,
}: {
  sessionId: string;
  open: boolean;
  at: TabMenuPoint | null;
  index: number;
  count: number;
  onClose: (which: CloseTabs) => void;
  onDismiss: () => void;
  onShare: (session: SessionEntity) => void;
  onDelete: (session: SessionEntity) => void;
  /** A write this menu made settled: its error, or null when it landed. */
  onWrite: (error: Error | null) => void;
}) {
  const { t } = useTranslation();
  const { data: session } = useSession(sessionId);
  const { pins, setPinned } = useSessionPins();
  const unread = useSessionUnread(sessionId);
  const [pane, setPane] = useState<SessionMenuPane>('root');
  // Read, not subscribed to: only the move pane needs the projects, while the menu is up.
  const projectsSnapshot = useProjectsSnapshot();
  const mute = useSetSessionsMuted({
    onSuccess: ({ reason }) => onWrite(reason),
    onError: onWrite,
  });
  // The toasts say where it went: the session's row lands somewhere in the sidebar, out of sight.
  const move = useMoveSession({
    onSuccess: (moved, { projectId }) => {
      onWrite(null);
      const target = projectsSnapshot()?.find((project) => project.id === projectId);
      const project = target?.isUnassigned ? t('projects.unassigned') : (target?.name ?? '');
      notifySuccess('sessionMoved', { name: moved.name, project });
    },
    onError: onWrite,
  });
  const visibility = useSetSessionHidden({
    onSuccess: (changed, { hidden }) => {
      onWrite(null);
      notifySuccess(hidden ? 'sessionHidden' : 'sessionShown', { name: changed.name });
    },
    onError: onWrite,
  });

  if (!session) {
    return (
      <SessionTabMenu
        open={open}
        at={at}
        index={index}
        count={count}
        onClose={onClose}
        onDismiss={onDismiss}
      />
    );
  }

  return (
    <DropdownMenu
      open={open}
      onOpenChange={(next) => {
        if (next) return;
        onDismiss();
        setPane('root');
      }}
    >
      <SessionMenuContent
        anchor={tabMenuAnchor(at)}
        sideOffset={2}
        pane={pane}
        onPaneChange={setPane}
        onMoved={onDismiss}
        pinned={pins.includes(session.id)}
        onPinChange={(pinned) => setPinned(session.id, pinned)}
        unread={unread.unread}
        onUnreadChange={unread.setUnread}
        muted={session.muted}
        onMutedChange={(next) => mute.mutate({ ids: [session.id], muted: next })}
        hidden={session.hidden}
        onHiddenChange={(hidden) => visibility.mutate({ id: session.id, hidden })}
        onMove={(projectId) => move.mutate({ id: session.id, projectId })}
        onShare={session.isCloud ? undefined : () => onShare(session)}
        onDelete={() => onDelete(session)}
        projects={(open ? (projectsSnapshot() ?? []) : []).map((target) => ({
          id: target.id,
          name: target.name,
          isUnassigned: target.isUnassigned,
        }))}
        currentProjectId={session.projectId}
      >
        <SessionTabCloseItems index={index} count={count} onClose={onClose} />
      </SessionMenuContent>
    </DropdownMenu>
  );
}
