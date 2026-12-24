import { type MouseEvent, useState } from 'react';
import type { SessionMenuPane } from '../../components/session-menu-content';
import { openTabOf } from '../../lib/open-tabs';
import type { TabMenuPoint } from '../lib/tab-menu-point';

/**
 * The strip's one menu, opened on a tab by a right-click: which tab, where,
 * and the pane it is on. One menu for the strip, mounted throughout: swapping
 * the root as a menu opens shuts it at once. `order` is the tabs as drawn; a
 * menu whose tab is gone is not open.
 */
export function useTabMenu(order: readonly string[]) {
  // The point stays after the menu shuts, so it fades out where it stood.
  const [menu, setMenu] = useState<{ key: string; at: TabMenuPoint; open: boolean } | null>(null);
  const [pane, setPane] = useState<SessionMenuPane>('root');
  const index = menu ? order.indexOf(menu.key) : -1;

  return {
    /** The key of the tab it was last opened on. */
    key: menu?.key ?? null,
    tab: menu ? openTabOf(menu.key) : null,
    at: menu?.at ?? null,
    index,
    open: menu?.open === true && index >= 0,
    pane,
    setPane,
    openOn: (key: string, event: MouseEvent) => {
      event.preventDefault();
      // Every menu opens on its first pane, whichever way the last one shut.
      setPane('root');
      setMenu({ key, at: { x: event.clientX, y: event.clientY }, open: true });
    },
    dismiss: () => {
      setMenu((current) => current && { ...current, open: false });
      setPane('root');
    },
  };
}
