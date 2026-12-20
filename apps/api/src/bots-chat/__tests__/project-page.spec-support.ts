import type { ProjectListPage } from '../../projects/database/project.repository.port';
import { decodeProjectListCursor } from '../../projects/domain/project-list-cursor.policy';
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
 * filters it (ids, Unassigned only, archived, a search in the name, names),
 * page by page after the cursor: a tool double that answered the whole list whatever it was asked
 * would hide a tool that forgot to narrow.
 */
export function projectPageOf<P extends ListedProject>(
  projects: readonly P[],
  query: FindProjectsQuery,
): ProjectListPage {
  const { filter } = query;
  const q = filter.q?.toLocaleLowerCase();
  const read = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();
  const names = filter.names?.map(read);
  const kept = projects.filter(
    (project) =>
      (filter.includeArchived || !project.archivedAt) &&
      (!filter.ids || filter.ids.includes(project.id)) &&
      (!filter.unassignedOnly || project.isUnassigned) &&
      (!q || project.name.toLocaleLowerCase().includes(q)) &&
      (!names || names.includes(read(project.name))),
  );
  const after = query.cursor ? decodeProjectListCursor(query.cursor).id : null;
  const from = after ? kept.findIndex((project) => project.id === after) + 1 : 0;
  const items = kept.slice(from, from + query.limit);
  const last = items.at(-1);
  return {
    items: items as unknown as ProjectListPage['items'],
    total: kept.length,
    next:
      last && from + query.limit < kept.length
        ? { key: '2026-01-01 00:00:00+00', id: last.id }
        : null,
  };
}
