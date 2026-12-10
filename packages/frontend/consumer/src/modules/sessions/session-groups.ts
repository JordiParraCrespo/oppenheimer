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
 * A live search: what a session list's search box narrows. A session matches
 * on its name, its project's name as the list draws it (`projectName`), or
 * any repository it has checked out, `owner/repo` whole, ignoring case.
 */
export function matchesQuery(
  session: SessionEntity,
  query: string,
  projectName?: string | null,
): boolean {
  const term = query.trim().toLowerCase();
  if (!term) return true;
  return [
    session.name,
    projectName ?? '',
    ...session.checkouts.map((checkout) => checkout.repositoryFullName),
  ].some((text) => text.toLowerCase().includes(term));
}
