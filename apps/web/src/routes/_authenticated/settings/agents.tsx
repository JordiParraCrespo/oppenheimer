import { createFileRoute } from '@tanstack/react-router';
import { agentsSettingsSearchSchema } from '@/features/sessions/lib/agents-settings-search';
import { AgentsSettingsScreen } from '@/features/sessions/screens/agents-settings';

/** Settings → Agents: what New session offers on this device, and Claude Code's settings (`?tab=claude-code`). */
export const Route = createFileRoute('/_authenticated/settings/agents')({
  validateSearch: agentsSettingsSearchSchema,
  component: AgentsSettingsScreen,
});
