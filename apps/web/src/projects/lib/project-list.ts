import {
  type ProjectEntity,
  type ProjectStatus,
  projectStatusOf,
  type SessionEntity,
  shortName,
} from '@oppenheimer/frontend-consumer';

/** The card's mono line: each repository's own name, `xrp-mobile · atlas`. */
export function projectRepositoriesLine(project: Pick<ProjectEntity, 'repositories'>): string {
  return project.repositories.map((repository) => shortName(repository.fullName)).join(' · ');
}

/**
 * Each project an open session sits in, with what its card's dot says (the API
 * refuses to delete such a project, `PROJECTS_005`, so Projects offers it no
 * checkbox). A plain record, so a sessions read narrowed to it keeps its
 * identity across a poll until a project's status moves, and the cards are not
 * drawn again for a session that changed nothing a card shows.
 */
export function projectSessionStates(
  sessions: readonly Pick<SessionEntity, 'projectId' | 'state'>[],
): Readonly<Record<string, ProjectStatus>> {
  const states: Record<string, ProjectStatus> = {};
  for (const { projectId } of sessions) {
    if (projectId && !(projectId in states))
      states[projectId] = projectStatusOf(projectId, sessions);
  }
  return states;
}
