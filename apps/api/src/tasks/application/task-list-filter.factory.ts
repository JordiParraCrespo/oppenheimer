import type { ListTasksQueryDto } from '@oppenheimer/shared';
import type { TaskListFilter } from '../database/task.repository.port';

/** `GET /tasks`'s narrowing as the repository reads it: a TODO day only with its reader's day and zone. */
export function taskListFilterOf(
  query: Omit<ListTasksQueryDto, 'limit' | 'cursor'>,
): TaskListFilter {
  const { status, todoDay, today, timeZone, ...narrowed } = query;
  const todo = todoDay && today && timeZone ? { day: todoDay, today, timeZone } : undefined;
  return { ...narrowed, statuses: status, todo };
}
