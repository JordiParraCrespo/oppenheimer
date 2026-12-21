import type { StatusState } from '@oppenheimer/design-system-web';
import {
  type ProjectEntity,
  type SessionEntity,
  shortName,
  type TaskEntity,
} from '@oppenheimer/frontend-consumer';

/** A project card's status: one of its sessions waits on you, one works, or none does. */
export type ProjectStatus = Extract<StatusState, 'needs-input' | 'running' | 'idle'>;

/**
 * What a project card's dot says, from its open sessions: Needs input when
 * any waits on you, Running when any works or lands, Idle otherwise.
 */
export function projectStatusOf(
  projectId: string,
  sessions: readonly Pick<SessionEntity, 'projectId' | 'state'>[],
): ProjectStatus {
  if (projectWaitingSessions(projectId, sessions).length > 0) return 'needs-input';
  const own = sessions.filter((session) => session.projectId === projectId);
  if (own.some((session) => session.state === 'working' || session.state === 'landing')) {
    return 'running';
  }
  return 'idle';
}

/**
 * The project's sessions that wait on you, the ones that make its card say
 * Needs input: its page lists each under Needs input, so the card's word
 * always leads to them.
 */
export function projectWaitingSessions<S extends Pick<SessionEntity, 'projectId' | 'state'>>(
  projectId: string,
  sessions: readonly S[],
): S[] {
  return sessions.filter(
    (session) => session.projectId === projectId && session.state === 'waiting-on-you',
  );
}

/** The card's mono line: each repository's own name, `xrp-mobile · atlas`. */
export function projectRepositoriesLine(project: Pick<ProjectEntity, 'repositories'>): string {
  return project.repositories.map((repository) => shortName(repository.fullName)).join(' · ');
}

/**
 * A project's page: the tasks that wait on a person (Needs input), the ones
 * being worked that do not (In progress), each in board order. Its one read
 * (`blockedOrDoing`) holds both; a task blocked while in progress is under
 * Needs input only.
 */
export function projectTaskGroups(projectId: string, tasks: readonly TaskEntity[]) {
  const own = tasks.filter((task) => task.projectId === projectId);
  return {
    blocked: own.filter((task) => task.isBlocked),
    doing: own.filter((task) => task.status === 'doing' && !task.isBlocked),
  };
}

/** A row under a project's Needs input: a session or a task that waits on you. */
export type NeedsInputRow =
  | { kind: 'session'; session: SessionEntity }
  | { kind: 'task'; task: TaskEntity };

/**
 * What a project's Needs input panel lists, in order: the sessions that make
 * its card say Needs input, then its blocked tasks in board order. Empty when
 * nothing waits on you.
 */
export function projectNeedsInputRows(
  projectId: string,
  sessions: readonly SessionEntity[],
  tasks: readonly TaskEntity[],
): NeedsInputRow[] {
  return [
    ...projectWaitingSessions(projectId, sessions).map((session) => ({
      kind: 'session' as const,
      session,
    })),
    ...projectTaskGroups(projectId, tasks).blocked.map((task) => ({ kind: 'task' as const, task })),
  ];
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
