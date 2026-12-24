import { z } from 'zod';

/** Settings → Agents in two views: what New session offers here, and Claude Code's own settings. */
export const AGENTS_SETTINGS_TABS = ['new-session', 'claude-code'] as const;
export type AgentsSettingsTab = (typeof AGENTS_SETTINGS_TABS)[number];

/** The page's search, so a tab is a link; New session, the default, is no key. */
export const agentsSettingsSearchSchema = z.object({
  tab: z.enum(AGENTS_SETTINGS_TABS).optional().catch(undefined),
});
export type AgentsSettingsSearch = z.infer<typeof agentsSettingsSearchSchema>;
