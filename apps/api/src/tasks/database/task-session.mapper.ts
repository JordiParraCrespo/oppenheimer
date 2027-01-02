import type { SessionId, TaskId } from '@oppenheimer/shared';
import type { TaskOfSession } from './task-session.repository.port';

/** A row of the task-session read. */
export interface TaskOfSessionRow {
  taskId: TaskId;
  sessionId: SessionId;
  title: string | null;
}

/** The task-session read's rows, as `TaskSessionRepository` reads them. */
export class TaskSessionMapper {
  static toTaskOfSession(row: TaskOfSessionRow): TaskOfSession {
    return { taskId: row.taskId, title: row.title ?? '', sessionId: row.sessionId };
  }
}
