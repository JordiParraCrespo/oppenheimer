import { getRouteApi } from '@tanstack/react-router';
import type {
  AgentsSettingsSearch,
  AgentsSettingsTab,
} from '@/features/sessions/lib/agents-settings-search';

const agentsSettingsRoute = getRouteApi('/_authenticated/settings/agents');

/**
 * The Agents tab on screen, read from the page's search and written back in
 * place: a tab is a view of one page, not a page to go Back to.
 */
export function useAgentsSettingsTab() {
  const search: AgentsSettingsSearch = agentsSettingsRoute.useSearch();
  const navigate = agentsSettingsRoute.useNavigate();
  return {
    tab: search.tab ?? ('new-session' as AgentsSettingsTab),
    setTab: (tab: AgentsSettingsTab) =>
      navigate({ search: { tab: tab === 'new-session' ? undefined : tab }, replace: true }),
  };
}
