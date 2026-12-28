import {
  type HostEntity,
  matchesQuery,
  type ProjectEntity,
  type SessionEntity,
  sessionAgentLabel,
  sessionSearchOf,
} from '@oppenheimer/frontend-consumer';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  activeFilters,
  agentOptions,
  applyFilters,
  DEFAULT_FILTERS,
  type FilterChipEntry,
  hostOptions,
  isFiltered,
  projectOptions,
  repositoryOptions,
  type SessionFilters,
  statusOptions,
  withoutChip,
} from '../lib/session-filters';
import { useSessionFilters } from './use-session-filters';

/**
 * Narrowing the sidebar's list: the filters, the settled search and the order,
 * with what the menu offers, the chips and the ways to change them. `narrow`
 * is what they leave of a list; `narrowed` is whether they leave any out.
 *
 * Filters and search are state, not URL: the console's URL is the open
 * session, and a filter must not change which one that is. The filters and
 * sort are kept on this device (`useSessionFilters`), so the list comes back
 * narrowed the way it was left; a remembered pick the menu no longer offers
 * reads as "all" and is forgotten. The search is not kept.
 */
export function useSidebarFilters({
  sessions,
  projects,
  hosts,
}: {
  /** Every session, hidden ones too: the menu's options are built from them. */
  sessions: SessionEntity[];
  projects: readonly ProjectEntity[];
  hosts: readonly HostEntity[];
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const projectsById = new Map(projects.map((project) => [project.id, project]));
  const options = {
    project: projectOptions(
      [...projectsById.values()].map((project) => ({
        id: project.id,
        name: project.isUnassigned ? t('projects.unassigned') : project.name,
      })),
      t('sessions.filters.allProjects'),
    ),
    repository: repositoryOptions(sessions, t('sessions.filters.allRepositories')),
    // An agent's name is the vendor's product name, the catalog's own.
    agent: agentOptions(sessions, t('sessions.filters.allAgents'), sessionAgentLabel),
    host: hostOptions(
      sessions,
      hosts.map((host) => ({ id: host.id, name: host.name })),
      t('sessions.filters.allHosts'),
    ),
    status: statusOptions(t('sessions.filters.allStatuses'), (status) =>
      t(`sessions.filters.statuses.${status}`),
    ),
  };
  const [filters, setFilters] = useSessionFilters(options);
  const search = sessionSearchOf(query, t('projects.unassigned'));
  const dirty = isFiltered(filters);

  return {
    filters,
    options,
    query,
    setQuery,
    /** A filter is set; the search alone is not one. */
    dirty,
    narrowed: dirty || query.trim().length > 0,
    chips: activeFilters(filters, options),
    /** What the filters and the search leave of `list`, in the picked order. */
    narrow: (list: SessionEntity[]) =>
      applyFilters(list, filters).filter((session) =>
        matchesQuery(session, search, projectsById.get(session.projectId)),
      ),
    change: (patch: Partial<SessionFilters>) => setFilters((current) => ({ ...current, ...patch })),
    /** Every facet back to all; the order stays. */
    clear: () => setFilters((current) => ({ ...DEFAULT_FILTERS, sort: current.sort })),
    clearChip: (chip: FilterChipEntry) => setFilters((current) => withoutChip(current, chip)),
  };
}
