import { createContext, type ReactNode, useContext } from 'react';
import type { NavItem, NavLink, ShellWorkspace } from '../lib/nav';

/**
 * What an app hands the shell once, at its authenticated layout: its
 * navigation, the account menu's extra links and the workspace to name.
 * Everything under `AppShell` reads this rather than being passed it.
 */
export interface ShellConfig {
  nav: readonly NavItem[];
  /** Links shown in the account menu above the appearance and language rows. */
  userMenuLinks?: readonly NavLink[];
  workspace?: ShellWorkspace;
  /**
   * What fills the sidebar between the brand row and the account menu,
   * replacing the nav list.
   *
   * The console's sidebar *is* its session list, which needs a product hook
   * and so cannot live in the kit. An app that has something better to put
   * there passes it; an app whose sidebar is a set of destinations passes
   * nothing and keeps the nav.
   */
  sidebar?: ReactNode;
  /**
   * A strip to the left of the sidebar, outside it: the console's `Rail`,
   * which switches between its lists (sessions, routines). Absent, the
   * sidebar is the leftmost thing on the page.
   */
  rail?: ReactNode;
  /**
   * Destinations the phone's tab bar has no room for, at the head of the
   * sidebar sheet on a phone (under 768px) and nowhere from 768px, where the
   * rail holds them all. With a menu, a screen without a sidebar
   * (`staticData.sidebar: 'none'`) still gets the sheet on a phone, holding
   * the menu alone, so every screen reaches it.
   */
  menu?: ReactNode;
  /**
   * The primary action at the foot of the phone's drawer, a floating pill
   * beside the account's avatar (the console's New session). From 768px the
   * foot is the account row alone.
   */
  menuAction?: ReactNode;
  /**
   * What the sidebar's top row shows, replacing the workspace avatar and name.
   *
   * The console puts its wordmark there: version 1 has one workspace per
   * account, so naming it in the chrome says nothing the reader does not know,
   * and the row is where the product names itself. An app with real workspaces
   * to tell apart passes nothing and keeps the avatar.
   */
  brand?: ReactNode;
  /**
   * Whether the app wears the full chrome: the 56px bar over the
   * content, the ⌘K command palette, and the hairline above the account row.
   * Default `true`.
   *
   * The console passes `false`. Its sidebar *is* its content, so a second row
   * of navigation has nothing to hold, and the version-1 artboards draw none
   * of the three. Nothing is lost with them: appearance and language live in
   * the account menu, and with one destination there is nothing to search.
   */
  chrome?: boolean;
}

const ShellContext = createContext<ShellConfig | null>(null);

export const ShellProvider = ShellContext.Provider;

export function useShell(): ShellConfig {
  const config = useShellConfig();
  if (!config) throw new Error('useShell must be used within <AppShell>');
  return config;
}

/** The shell's config, or `null` outside `AppShell` — for hooks that also take it as an argument. */
export function useShellConfig(): ShellConfig | null {
  return useContext(ShellContext);
}
