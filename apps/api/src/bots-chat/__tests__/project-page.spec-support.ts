import type { ProjectListPage } from '../../projects/database/project.repository.port';
import type { FindProjectsQuery } from '../../projects/queries/find-projects/find-projects.query';

/** The parts of a project the doubles below filter on. */
interface ListedProject {
  id: string;
  name: string;
  isUnassigned?: boolean;
  archivedAt?: Date | null;
}

/**
 * What the projects list answers `query` from `projects`, as the repository
 * filters it (ids, Unassigned only, archived, a search in the name), in one
 * page: a tool double that answered the whole list whatever it was asked
 * would hide a tool that forgot to narrow.
 */
export function projectPageOf<P extends ListedProject>(
  projects: readonly P[],
  query: FindProjectsQuery,
): ProjectListPage {
  const { filter } = query;
  const q = filter.q?.toLocaleLowerCase();
  const kept = projects.filter(
    (project) =>
      (filter.includeArchived || !project.archivedAt) &&
      (!filter.ids || filter.ids.includes(project.id)) &&
      (!filter.unassignedOnly || project.isUnassigned) &&
      (!q || project.name.toLocaleLowerCase().includes(q)),
  );
  return {
    items: kept.slice(0, query.limit) as unknown as ProjectListPage['items'],
    total: kept.length,
    next: null,
  };
}
