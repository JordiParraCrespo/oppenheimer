import {
  SESSION_SEARCH_FIELDS,
  type SessionSearchField,
} from '@oppenheimer/shared/schemas/session';
import type { ProjectEntity } from '../projects/project.entity';
import type { SessionEntity } from './session.entity';

/**
 * A session list's groups, the console's sidebar and the phone's Sessions tab
 * alike: one per project, in the order given, each holding the sessions that
 * belong to it. An empty project is still a group, which a list may leave
 * undrawn, and a session whose project the list does not hold (archived
 * meanwhile, or not yet loaded) goes last under no header rather than
 * vanishing.
 */
export interface ProjectGroup {
  project: ProjectEntity | null;
  sessions: SessionEntity[];
}

export function groupByProject(
  projects: readonly ProjectEntity[],
  sessions: readonly SessionEntity[],
): ProjectGroup[] {
  const byProject = new Map<string, SessionEntity[]>(projects.map((project) => [project.id, []]));
  const orphans: SessionEntity[] = [];
  for (const session of sessions) {
    const list = byProject.get(session.projectId);
    if (list) list.push(session);
    else orphans.push(session);
  }
  const groups: ProjectGroup[] = projects.map((project) => ({
    project,
    sessions: byProject.get(project.id) ?? [],
  }));
  if (orphans.length) groups.push({ project: null, sessions: orphans });
  return groups;
}

/**
 * A session search as a list asks it, of the sessions it holds and of the API
 * for the rest: the trimmed term, and whether it matches the label the reader
 * sees for the Unassigned project (in their language, which the stored name
 * is not).
 */
export interface SessionSearch {
  term: string;
  unassigned: boolean;
}

export function sessionSearchOf(query: string, unassignedLabel: string): SessionSearch {
  const term = query.trim();
  const folded = term.toLowerCase();
  return { term, unassigned: folded.length > 0 && unassignedLabel.toLowerCase().includes(folded) };
}

/**
 * A live search over the sessions a list holds, by the rule the API keeps for
 * the rest (`SESSION_SEARCH_FIELDS`): the name, the project's stored name (or
 * the Unassigned project, when the term matched its label) and any checkout's
 * `owner/repo`, ignoring case.
 */
export function matchesQuery(
  session: SessionEntity,
  search: SessionSearch,
  project?: Pick<ProjectEntity, 'name' | 'isUnassigned'> | null,
): boolean {
  const term = search.term.toLowerCase();
  if (!term) return true;
  const holds = (text: string) => text.toLowerCase().includes(term);
  const matches: Record<SessionSearchField, () => boolean> = {
    name: () => holds(session.name),
    project: () =>
      Boolean(project) &&
      (holds(project?.name ?? '') || (search.unassigned && project?.isUnassigned === true)),
    repository: () => session.checkouts.some((checkout) => holds(checkout.repositoryFullName)),
  };
  return SESSION_SEARCH_FIELDS.some((field) => matches[field]());
}
