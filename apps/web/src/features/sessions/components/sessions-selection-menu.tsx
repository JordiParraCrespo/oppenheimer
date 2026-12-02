import {
  DropdownMenu,
  DropdownMenuBack,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuPaneItem,
  DropdownMenuSeparator,
  SearchList,
  type SearchListOption,
} from '@oppenheimer/design-system-web';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

/** Where a right-click landed, in viewport pixels. */
export type MenuPoint = { x: number; y: number };

/**
 * The picked rows' right-click menu, opened at the pointer: the selection
 * bar's actions (pin, move, delete, clear) for a reader whose hand is on the
 * rows, not the head. Move slides to a pane, as on a row's own menu. It has
 * no trigger; the point is its anchor.
 */
export function SessionsSelectionMenu({
  at,
  onClose,
  count,
  allPinned,
  onPinToggle,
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
  moveOptions: SearchListOption[];
  /** The project every picked row shares: shown ticked, and not a target. */
  currentProjectId: string | null;
  onMove: (projectId: string) => void;
  moveDisabled: boolean;
  onDelete: () => void;
  onClear: () => void;
}) {
  const { t } = useTranslation();
  const [pane, setPane] = useState<'root' | 'move'>('root');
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
        className={pane === 'root' ? 'min-w-47.5' : 'w-68'}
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
            <DropdownMenuItem onClick={onClear}>{t('sessions.selection.clear')}</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" disabled={count === 0} onClick={onDelete}>
              {t('sessions.selection.delete')}
            </DropdownMenuItem>
          </>
        ) : (
          <>
            <DropdownMenuBack onClick={() => setPane('root')}>
              {t('sessions.sidebar.moveTitle')}
            </DropdownMenuBack>
            <DropdownMenuSeparator />
            <SearchList
              size="sm"
              className="-mx-1 -mb-1"
              aria-label={t('sessions.sidebar.moveTitle')}
              options={moveOptions}
              value={currentProjectId}
              onPick={(option) => {
                onClose();
                setPane('root');
                onMove(option.value);
              }}
              searchPlaceholder={t('common.search.projects')}
              emptyText={(query) => t('common.search.noMatch', { query })}
            />
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
