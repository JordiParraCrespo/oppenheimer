import { DropdownMenuContent } from '@oppenheimer/design-system-web';
import type { ComponentProps } from 'react';
import { type TabMenuPoint, tabMenuAnchor } from '../lib/tab-menu-point';
import { SessionTabCloseItems } from './session-tab-close-items';

/**
 * A tab's right-click menu over Sessions when it holds only the closes: a
 * bot's tab, or a session's before the session has loaded. A session's tab
 * draws `SessionTabSessionMenu` instead, the same closes over the session's
 * own menu. Both are the content of the strip's one `DropdownMenu`, which
 * stays mounted while the tab under it changes.
 */
export function SessionTabMenu({
  at,
  ...closes
}: ComponentProps<typeof SessionTabCloseItems> & {
  /** Where it opened; null before it first has. */
  at: TabMenuPoint | null;
}) {
  return (
    <DropdownMenuContent anchor={tabMenuAnchor(at)} sideOffset={2}>
      <SessionTabCloseItems {...closes} />
    </DropdownMenuContent>
  );
}
