/** The panel's tabs, in order: what the bot does, what it may do, and the files that make it who it is. */
export const PANEL_TABS = ['activity', 'permissions', 'files'] as const;
export type PanelTab = (typeof PANEL_TABS)[number];
