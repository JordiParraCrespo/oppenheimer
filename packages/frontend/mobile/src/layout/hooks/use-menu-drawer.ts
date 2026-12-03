import { createContext, useContext } from 'react';

export interface MenuDrawerControls {
  open: () => void;
  close: () => void;
}

export const MenuDrawerContext = createContext<MenuDrawerControls | null>(null);

/**
 * Opens and closes the app's menu drawer (`MenuDrawer`) from anything under
 * it: a tab's menu button, a row in the drawer that navigates. Outside a
 * drawer it does nothing, so a screen shown on its own still renders.
 */
export function useMenuDrawer(): MenuDrawerControls {
  return useContext(MenuDrawerContext) ?? NO_DRAWER;
}

const NO_DRAWER: MenuDrawerControls = { open: () => {}, close: () => {} };
