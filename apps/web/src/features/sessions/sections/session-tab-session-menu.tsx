import type { SessionEntity } from '@oppenheimer/frontend-consumer';
import { useSession } from '@oppenheimer/frontend-consumer/react';
import { SessionMenuContent, type SessionMenuPane } from '../components/session-menu-content';
import { SessionTabCloseItems } from '../components/session-tab-close-items';
import { SessionTabMenu } from '../components/session-tab-menu';
import { useSessionMenuWrites } from '../hooks/use-session-menu-writes';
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
  const { data: session } = useSession(sessionId);
  const { pins, setPinned } = useSessionPins();
  const unread = useSessionUnread(sessionId);
  const writes = useSessionMenuWrites(onWrite);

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
      onMutedChange={(muted) => writes.setMuted(session, muted)}
      hidden={session.hidden}
      onHiddenChange={(hidden) => writes.setHidden(session, hidden)}
      onMove={(projectId) => writes.move(session, projectId)}
      onShare={session.isCloud ? undefined : () => onShare(session)}
      onDelete={() => onDelete(session)}
      moveList={(onPick) => (
        <MoveProjectPicker
          size="sm"
          current={session.projectId}
          onPick={(project) => {
            writes.pickProject(project);
            onPick(project.id);
          }}
        />
      )}
    >
      <SessionTabCloseItems index={index} count={count} onClose={onClose} />
    </SessionMenuContent>
  );
}
