import { recordOf } from '@oppenheimer/shared/json';
import type { TaskOfSession } from './task-session.repository.port';

/** The task-session read's rows, as `TaskSessionRepository` reads them. */
export class TaskSessionMapper {
  static toTaskOfSession(row: unknown): TaskOfSession {
    const r = recordOf(row);
    return {
      taskId: String(r.taskId),
      title: String(r.title ?? ''),
      sessionId: String(r.sessionId),
    };
  }
}
