import type { TaskOfSession } from './database/task-session.repository.port';

/** The task-session read's rows, as `TaskSessionRepository` reads them. */
export class TaskSessionMapper {
  static toTaskOfSession(row: unknown): TaskOfSession {
    const r = typeof row === 'object' && row !== null ? (row as Record<string, unknown>) : {};
    return {
      taskId: String(r.taskId),
      title: String(r.title ?? ''),
      sessionId: String(r.sessionId),
    };
  }
}
