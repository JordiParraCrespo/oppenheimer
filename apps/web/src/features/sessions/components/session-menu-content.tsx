import {
  DropdownMenuBack,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuPaneItem,
  DropdownMenuSeparator,
} from '@oppenheimer/design-system-web';
import type { ComponentProps, ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { moveProjectOptions } from '../lib/session-groups';
import { MoveProjectList } from './move-project-list';

/** Which pane the menu shows: its first level, or one an item slid it to. */
export type SessionMenuPane = 'root' | 'move' | 'notify';

/**
 * What a session's menu does, wherever it opens: its sidebar row's ellipsis
 * or a right-click on its tab. Move slides the menu to a pane rather than a
 * submenu, like the account menu's Appearance, and so does Notifications &
 * read, which holds the reader's own marks (unread on this device, muted on
 * every device). The project the session is in stays listed, ticked and not
 * choosable, so the pane says where the session is.
 *
 * Rename and Select are the sidebar's: rename types into the row, and Select
 * starts picking rows. A surface without them leaves them out. `children`
 * leads the first pane, for what only that surface offers (a tab's closes).
 * The pane is the caller's, so the menu can go back to its first one when it
 * shuts.
 */
export function SessionMenuContent({
  pane,
  onPaneChange,
  onMoved,
  pinned,
  onPinChange,
  unread,
  onUnreadChange,
  muted,
  onMutedChange,
  hidden,
  onHiddenChange,
  onSelect,
  onRename,
  onMove,
  onShare,
  onDelete,
  projects,
  currentProjectId,
  children,
  ...position
}: Pick<ComponentProps<typeof DropdownMenuContent>, 'align' | 'anchor' | 'side' | 'sideOffset'> & {
  pane: SessionMenuPane;
  onPaneChange: (pane: SessionMenuPane) => void;
  /** A project was picked: the menu shuts. */
  onMoved: () => void;
  pinned: boolean;
  onPinChange: (pinned: boolean) => void;
  /** Whether the reader marked the session to come back to. */
  unread: boolean;
  onUnreadChange: (unread: boolean) => void;
  /** Whether the reader turned off this session's notifications. */
  muted: boolean;
  onMutedChange: (muted: boolean) => void;
  hidden: boolean;
  onHiddenChange: (hidden: boolean) => void;
  onSelect?: () => void;
  onRename?: () => void;
  onMove: (projectId: string) => void;
  /** Absent: a session with no terminal to share (a cloud one, shared at its vendor). */
  onShare?: () => void;
  onDelete: () => void;
  projects: { id: string; name: string; isUnassigned?: boolean }[];
  /** The project the session is in: shown ticked, and not a target. */
  currentProjectId: string | null;
  children?: ReactNode;
}) {
  const { t } = useTranslation();

  const back = (title: string) => (
    <>
      <DropdownMenuBack onClick={() => onPaneChange('root')}>{title}</DropdownMenuBack>
      <DropdownMenuSeparator />
    </>
  );
  // Each pane owns its width and what it draws: a new pane is a row here.
  const panes: Record<SessionMenuPane, { width: string; render: () => ReactNode }> = {
    root: {
      width: 'min-w-47.5',
      render: () => (
        <>
          {children ? (
            <>
              {children}
              <DropdownMenuSeparator />
            </>
          ) : null}
          <DropdownMenuItem onClick={() => onPinChange(!pinned)}>
            {pinned ? t('sessions.sidebar.unpin') : t('sessions.sidebar.pin')}
          </DropdownMenuItem>
          {onRename ? (
            <DropdownMenuItem onClick={onRename}>{t('sessions.sidebar.rename')}</DropdownMenuItem>
          ) : null}
          <DropdownMenuPaneItem onClick={() => onPaneChange('move')}>
            {t('sessions.sidebar.move')}
          </DropdownMenuPaneItem>
          {onShare ? (
            <DropdownMenuItem onClick={onShare}>{t('sessions.sidebar.share')}</DropdownMenuItem>
          ) : null}
          <DropdownMenuPaneItem onClick={() => onPaneChange('notify')}>
            {t('sessions.sidebar.notifyTitle')}
          </DropdownMenuPaneItem>
          {onSelect ? (
            <DropdownMenuItem onClick={onSelect}>{t('sessions.sidebar.select')}</DropdownMenuItem>
          ) : null}
          <DropdownMenuItem onClick={() => onHiddenChange(!hidden)}>
            {hidden ? t('sessions.sidebar.show') : t('sessions.sidebar.hide')}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onClick={onDelete}>
            {t('sessions.sidebar.delete')}
          </DropdownMenuItem>
        </>
      ),
    },
    notify: {
      width: 'min-w-47.5',
      render: () => (
        <>
          {back(t('sessions.sidebar.notifyTitle'))}
          <DropdownMenuItem onClick={() => onUnreadChange(!unread)}>
            {unread ? t('sessions.sidebar.markRead') : t('sessions.sidebar.markUnread')}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => onMutedChange(!muted)}>
            {muted ? t('sessions.sidebar.unmute') : t('sessions.sidebar.mute')}
          </DropdownMenuItem>
        </>
      ),
    },
    move: {
      width: 'w-47.5 min-w-47.5',
      render: () => (
        <>
          {back(t('sessions.sidebar.moveTitle'))}
          {projects.length === 0 ? (
            <DropdownMenuItem disabled>{t('sessions.sidebar.moveNone')}</DropdownMenuItem>
          ) : (
            <MoveProjectList
              size="sm"
              options={moveProjectOptions(t, projects, currentProjectId)}
              value={currentProjectId}
              onPick={(projectId) => {
                onMove(projectId);
                onMoved();
                onPaneChange('root');
              }}
            />
          )}
        </>
      ),
    },
  };
  const current = panes[pane];

  return (
    <DropdownMenuContent {...position} className={current.width}>
      {current.render()}
    </DropdownMenuContent>
  );
}
