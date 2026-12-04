import { DropdownMenu, DropdownMenuContent } from '@oppenheimer/design-system-web';
import type { ComponentProps } from 'react';
import { type TabMenuPoint, tabMenuAnchor } from '../lib/tab-menu-point';
import { SessionTabCloseItems } from './session-tab-close-items';

/**
 * A tab's right-click menu over Sessions when it holds only the closes: a
 * bot's tab, or a session's before the session has loaded. A session's tab
 * opens `SessionTabSessionMenu`, the same closes over the session's own menu.
 */
export function SessionTabMenu({
  open,
  at,
  onDismiss,
  ...closes
}: ComponentProps<typeof SessionTabCloseItems> & {
  open: boolean;
  /** Where it opened; null before it first has. */
  at: TabMenuPoint | null;
  onDismiss: () => void;
}) {
  return (
    <DropdownMenu
      open={open}
      onOpenChange={(next) => {
        if (!next) onDismiss();
      }}
    >
      <DropdownMenuContent anchor={tabMenuAnchor(at)} sideOffset={2}>
        <SessionTabCloseItems {...closes} />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
