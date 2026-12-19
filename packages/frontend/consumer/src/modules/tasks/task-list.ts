import type { TaskEntity } from './task.entity';

/**
 * One page of the task list as the API answers it: its tasks in board order,
 * how many match the filter in all, and the cursor for the next page (null
 * on the last).
 */
export interface TaskListPage {
  tasks: TaskEntity[];
  total: number;
  nextCursor: string | null;
}

/**
 * The tasks a filter keeps, walked page by page. `stoppedShort` is why the
 * walk ended before the last page (a later page failed, or the walk reached
 * its bound): the tasks are some of them, and the screen says so. `null`
 * when they are all.
 */
export interface TaskWalk {
  tasks: TaskEntity[];
  stoppedShort: Error | null;
}

/** How many tasks a project or a milestone holds, and how many of them are done. */
export interface TaskTally {
  total: number;
  done: number;
}

/**
 * The workspace's tasks counted by the API: in all, and per project and per
 * milestone by id. A project or milestone with no task is absent.
 */
export interface TaskBreakdown {
  total: number;
  byProject: Readonly<Record<string, TaskTally>>;
  byMilestone: Readonly<Record<string, TaskTally>>;
}
