import type { EditorPageSize } from '@oppenheimer/design-system-web';

/**
 * How the shell frames the screen under it. A screen is a page: the shell
 * draws the frame (`PageFrame`: a column that scrolls, a measure and a
 * gutter) at the measure the route names, and the screen renders its content
 * and nothing of the frame. The pane's value is that measure,
 * `EditorPageBody`'s `size`. A screen's bar that must stay put while its page
 * scrolls (a pull request's toolbar) goes in the shell's slot above the frame
 * (`PaneBar`), not in a frame of its own.
 *
 * `full` is only a box that is the pane and must not scroll outside itself:
 * the session terminal, which sizes itself from the pane and loses scrollback
 * to every pixel of padding.
 *
 * A route declares it as `staticData`, as an auth page declares its legal
 * note, so the shell reads it off the match instead of a screen reaching up
 * into the layout. A layout route declares it for its subtree (Plan,
 * Automations, Pull requests) and renders only its `Outlet`; a route whose
 * views are search params (a pull request's briefing, description and diff)
 * declares it as a function of its search.
 */
export type ContentPane = EditorPageSize | 'full';

type PaneDeclaration = ContentPane | ((search: Record<string, unknown>) => ContentPane);

const DEFAULT_CONTENT_PANE: ContentPane = 'narrow';

declare module '@tanstack/react-router' {
  interface StaticDataRouteOption {
    /**
     * A page at that measure (`EditorPageBody`'s `size`: `status`,
     * `composer`, `prompt`, `narrow` — the default — `wide`, `board`,
     * `fluid`), or `full`, a box that is the pane. A function of the route's search when
     * its views are search params.
     */
    pane?: PaneDeclaration;
    /**
     * `own`: the screen draws the bar above its page itself, with something
     * in its slots (a bot's chat, through `PageBar`) or as a toolbar of its
     * own led by `SidebarToggle` (a pull request's). Absent, the shell draws
     * the bar every console page opens with: the sidebar toggle alone.
     * `own-on-phone`: the screen draws it below 768px only, where its page is
     * a list whose head leads with the toggle (the Inbox); from 768px the
     * shell draws its own.
     */
    bar?: 'own' | 'own-on-phone';
    /**
     * `none`: the page stands beside the rail with no sidebar (a Plan
     * artifact, which takes the window). Absent, the shell draws the sidebar.
     */
    sidebar?: 'none';
    /**
     * `hidden`: on a phone the rail's floating tab bar is not drawn and the
     * screen takes its room (a session, whose prompt sits at the foot). From
     * 768px the rail is the column and stays. Absent, the tab bar is drawn.
     */
    tabBar?: 'hidden';
  }
}

/** Whether a route in the chain goes without the sidebar, so the shell draws none. */
export function screenHasNoSidebar(
  matches: readonly { staticData: { sidebar?: 'none' } }[],
): boolean {
  return matches.some((match) => match.staticData.sidebar === 'none');
}

/** Whether a route in the chain hides the phone's tab bar, so the shell draws the rail only from 768px. */
export function screenHidesTabBar(
  matches: readonly { staticData: { tabBar?: 'hidden' } }[],
): boolean {
  return matches.some((match) => match.staticData.tabBar === 'hidden');
}

/** Whether a route in the chain draws its own bar, so the shell draws none. */
export function screenOwnsBar(
  matches: readonly { staticData: { bar?: 'own' | 'own-on-phone' } }[],
): boolean {
  return matches.some((match) => match.staticData.bar === 'own');
}

/** Whether a route in the chain draws its own bar on a phone, so the shell draws its bar from 768px only. */
export function screenOwnsBarOnPhone(
  matches: readonly { staticData: { bar?: 'own' | 'own-on-phone' } }[],
): boolean {
  return matches.some((match) => match.staticData.bar === 'own-on-phone');
}

/**
 * The innermost match that declares a pane wins, so a layout route can set one
 * for its whole subtree and a single screen can still override it.
 */
export function resolveContentPane(
  matches: readonly { staticData: { pane?: PaneDeclaration }; search?: unknown }[],
): ContentPane {
  for (let index = matches.length - 1; index >= 0; index -= 1) {
    const match = matches[index];
    const pane = match?.staticData.pane;
    if (typeof pane === 'function') return pane((match?.search ?? {}) as Record<string, unknown>);
    if (pane) return pane;
  }
  return DEFAULT_CONTENT_PANE;
}
