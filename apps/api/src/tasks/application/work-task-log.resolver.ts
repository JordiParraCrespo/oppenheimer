import { Inject, Injectable } from '@nestjs/common';
import {
  WORK_ANALYTICS_BATCH,
  type WorkAnalyticsReader,
  type WorkRange,
} from '../database/work-analytics.repository.port';
import type { WorkEvent, WorkTask } from '../domain/work-analytics.policy';
import { WORK_ANALYTICS_READER } from '../tasks.di-tokens';

/** Every task the range touches: each one's log, oldest first, and its row as it is now. */
export interface WorkTaskLog {
  events: Map<string, WorkEvent[]>;
  tasks: Map<string, WorkTask>;
}

/**
 * Reads the log of every task a range touches, however many: the tasks are
 * walked in id order a batch at a time, and each batch's events and rows are
 * read together, so no statement or list of ids grows with the workspace.
 * The range is at most 90 days, which is what bounds the walk.
 */
@Injectable()
export class WorkTaskLogResolver {
  constructor(
    @Inject(WORK_ANALYTICS_READER)
    private readonly work: WorkAnalyticsReader,
  ) {}

  async read(range: WorkRange): Promise<WorkTaskLog> {
    const events = new Map<string, WorkEvent[]>();
    const tasks = new Map<string, WorkTask>();
    let after: string | null = null;
    for (;;) {
      const ids = await this.work.followedTasks(range, after, WORK_ANALYTICS_BATCH);
      if (ids.length === 0) break;
      const [rows, taskRows] = await Promise.all([
        this.work.taskEvents(range, ids),
        this.work.tasks(range.organizationId, ids),
      ]);
      for (const row of rows) {
        const event: WorkEvent = { ...row, at: row.occurredAt.getTime() };
        const log = events.get(row.taskId);
        if (log) log.push(event);
        else events.set(row.taskId, [event]);
      }
      for (const task of taskRows) tasks.set(task.id, task);
      if (ids.length < WORK_ANALYTICS_BATCH) break;
      after = ids[ids.length - 1] as string;
    }
    return { events, tasks };
  }
}
