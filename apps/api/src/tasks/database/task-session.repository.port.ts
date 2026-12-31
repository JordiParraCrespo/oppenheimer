import type { OrganizationId, SessionId, TaskId } from '@oppenheimer/shared';

/** A task that holds a session, started from it or linked to it. */
export interface TaskOfSession {
  taskId: TaskId;
  title: string;
  sessionId: SessionId;
}

/**
 * The tasks module's published read of which tasks hold which sessions, for
 * Analytics, which counts a task by its sessions' time and usage. A read port:
 * it hands out no task. Bound to `TASK_SESSION_READER`, exported by
 * `TasksModule`.
 */
export interface TaskSessionReader {
  /** The workspace's tasks holding any of `sessionIds`, one row per task and session. */
  tasksOfSessions(
    organizationId: OrganizationId,
    sessionIds: readonly SessionId[],
  ): Promise<TaskOfSession[]>;
}
