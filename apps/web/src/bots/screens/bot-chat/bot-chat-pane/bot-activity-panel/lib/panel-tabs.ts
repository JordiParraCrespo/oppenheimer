/** The panel's tabs, in order: what the bot does, what it may do, what it knows, what it can do. */
export const PANEL_TABS = ['activity', 'permissions', 'memory', 'skills'] as const;
export type PanelTab = (typeof PANEL_TABS)[number];
