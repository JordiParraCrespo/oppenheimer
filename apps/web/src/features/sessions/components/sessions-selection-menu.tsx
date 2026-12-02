import {
  DropdownMenu,
  DropdownMenuBack,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuPaneItem,
  DropdownMenuSeparator,
  type SearchListOption,
} from '@oppenheimer/design-system-web';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { MenuPoint } from '../hooks/use-session-selection';
import { MoveProjectList } from './move-project-list';

/**
 * The picked rows' right-click menu, opened at the pointer: the selection
 * bar's actions (pin, move, delete, clear) for a reader whose hand is on the
 * rows, not the head, and the reader's own marks on this device (read,
 * muted) for all of them at once. Move and Notifications & read slide to a
 * pane, as on a row's own menu. Each mark is one toggle: when every picked
 * row has it, the item takes it off; otherwise it puts it on all. It has no
 * trigger; the point is its anchor.
 */
export function SessionsSelectionMenu({
  at,
  onClose,
  count,
  allPinned,
  onPinToggle,
  allUnread,
  onUnreadChange,
  allMuted,
  onMutedChange,
  moveOptions,
  currentProjectId,
  onMove,
  moveDisabled,
  onDelete,
  onClear,
}: {
  at: MenuPoint | null;
  onClose: () => void;
  count: number;
  allPinned: boolean;
  onPinToggle: () => void;
  /** Whether every picked row is marked unread. */
  allUnread: boolean;
  onUnreadChange: (unread: boolean) => void;
  /** Whether every picked row's notifications are muted on this device. */
  allMuted: boolean;
  onMutedChange: (muted: boolean) => void;
  moveOptions: SearchListOption[];
  /** The project every picked row shares: shown ticked, and not a target. */
  currentProjectId: string | null;
  onMove: (projectId: string) => void;
  moveDisabled: boolean;
  onDelete: () => void;
  onClear: () => void;
}) {
  const { t } = useTranslation();
  const [pane, setPane] = useState<'root' | 'move' | 'notify'>('root');
  const anchor = at
    ? { getBoundingClientRect: () => DOMRect.fromRect({ x: at.x, y: at.y, width: 0, height: 0 }) }
    : undefined;

  return (
    <DropdownMenu
      open={at !== null}
      onOpenChange={(next) => {
        if (next) return;
        onClose();
        setPane('root');
      }}
    >
      <DropdownMenuContent
        anchor={anchor}
        align="start"
        sideOffset={2}
        className={pane === 'move' ? 'w-68' : 'min-w-47.5'}
      >
        {pane === 'root' ? (
          <>
            <DropdownMenuGroup>
              <DropdownMenuLabel>{t('sessions.selection.count', { count })}</DropdownMenuLabel>
            </DropdownMenuGroup>
            <DropdownMenuItem disabled={count === 0} onClick={onPinToggle}>
              {allPinned ? t('sessions.selection.unpin') : t('sessions.selection.pin')}
            </DropdownMenuItem>
            <DropdownMenuPaneItem
              disabled={count === 0 || moveDisabled}
              onClick={() => setPane('move')}
            >
              {t('sessions.selection.move')}
            </DropdownMenuPaneItem>
            <DropdownMenuPaneItem disabled={count === 0} onClick={() => setPane('notify')}>
              {t('sessions.sidebar.notifyTitle')}
            </DropdownMenuPaneItem>
            <DropdownMenuItem onClick={onClear}>{t('sessions.selection.clear')}</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" disabled={count === 0} onClick={onDelete}>
              {t('sessions.selection.delete')}
            </DropdownMenuItem>
          </>
        ) : pane === 'notify' ? (
          <>
            <DropdownMenuBack onClick={() => setPane('root')}>
              {t('sessions.sidebar.notifyTitle')}
            </DropdownMenuBack>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => onUnreadChange(!allUnread)}>
              {allUnread ? t('sessions.sidebar.markRead') : t('sessions.sidebar.markUnread')}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => onMutedChange(!allMuted)}>
              {allMuted ? t('sessions.sidebar.unmute') : t('sessions.sidebar.mute')}
            </DropdownMenuItem>
          </>
        ) : (
          <>
            <DropdownMenuBack onClick={() => setPane('root')}>
              {t('sessions.sidebar.moveTitle')}
            </DropdownMenuBack>
            <DropdownMenuSeparator />
            <MoveProjectList
              size="sm"
              options={moveOptions}
              value={currentProjectId}
              onPick={(projectId) => {
                onClose();
                setPane('root');
                onMove(projectId);
              }}
            />
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
