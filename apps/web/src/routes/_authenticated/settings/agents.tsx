import { createFileRoute } from '@tanstack/react-router';
import { agentsSettingsSearchSchema } from '@/sessions/lib/agents-settings-search';
import { AgentsSettingsScreen } from '@/sessions/screens/agents-settings/agents-settings';

/** Settings → Agents: what New session offers on this device, and Claude Code's settings (`?tab=claude-code`). */
export const Route = createFileRoute('/_authenticated/settings/agents')({
  validateSearch: agentsSettingsSearchSchema,
  component: AgentsSettingsScreen,
});
