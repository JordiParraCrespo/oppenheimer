import type { ProjectEntity, SessionEntity } from '@oppenheimer/frontend-consumer';
import {
  useMoveSession,
  useProjectsSnapshot,
  useSession,
  useSetSessionHidden,
  useSetSessionsMuted,
} from '@oppenheimer/frontend-consumer/react';
import { notifySuccess } from '@oppenheimer/frontend-web';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { SessionMenuContent, type SessionMenuPane } from '../components/session-menu-content';
import { SessionTabCloseItems } from '../components/session-tab-close-items';
import { SessionTabMenu } from '../components/session-tab-menu';
import { useSessionPins } from '../hooks/use-session-pins';
import { useSessionUnread } from '../hooks/use-session-unread';
import type { CloseTabs } from '../lib/open-tabs';
import { type TabMenuPoint, tabMenuAnchor } from '../lib/tab-menu-point';
import { MoveProjectPicker } from './move-project-picker';

/**
 * A session tab's right-click menu: the tab's closes, then what the session's
 * sidebar row offers (pin, move, share, notifications and read, hide,
 * delete), making the same writes, so the row and the tab never disagree.
 * The pins are the device's list the sidebar reads too. Rename and Select stay
 * the sidebar's, since both act on the row itself.
 *
 * It is the content of the strip's one `DropdownMenu`, whose pane the strip
 * holds so it goes back to the first one when the menu shuts. Until the
 * session has loaded it holds only the closes. The delete and share dialogs
 * outlive the menu, so they go up; so does a failed write, which the strip
 * shows where the menu was, since a menu shuts on its pick.
 */
export function SessionTabSessionMenu({
  sessionId,
  pane,
  onPaneChange,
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
  pane: SessionMenuPane;
  onPaneChange: (pane: SessionMenuPane) => void;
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
  // Read, not subscribed to: only a move's toast names a project.
  const projectsSnapshot = useProjectsSnapshot();
  const mute = useSetSessionsMuted({
    onSuccess: ({ reason }) => onWrite(reason),
    onError: onWrite,
  });
  // The toasts say where it went: the session's row lands somewhere in the sidebar, out of sight.
  const movedTo = useRef<ProjectEntity | null>(null);
  const move = useMoveSession({
    onSuccess: (moved, { projectId }) => {
      onWrite(null);
      // The pick, which may be past the walk of every project; else the walk.
      const target =
        (movedTo.current?.id === projectId ? movedTo.current : undefined) ??
        projectsSnapshot()?.find((project) => project.id === projectId);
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
    return <SessionTabMenu at={at} index={index} count={count} onClose={onClose} />;
  }

  return (
    <SessionMenuContent
      anchor={tabMenuAnchor(at)}
      sideOffset={2}
      pane={pane}
      onPaneChange={onPaneChange}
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
      moveList={(onPick) => (
        <MoveProjectPicker
          size="sm"
          current={session.projectId}
          onPick={(project) => {
            movedTo.current = project;
            onPick(project.id);
          }}
        />
      )}
    >
      <SessionTabCloseItems index={index} count={count} onClose={onClose} />
    </SessionMenuContent>
  );
}
