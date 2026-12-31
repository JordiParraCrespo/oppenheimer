import type { SelectQueryBuilder } from 'typeorm';
import { DONE_TASK_STATUS } from '../domain/task.entity';
import type { TaskOrmEntity } from './task.orm-entity';
import type { TaskListFilter, TodoDayFilter } from './task.repository.port';

/**
 * The task list's filters, for `TaskRepository` alone: `query` is the caller's
 * scoped read, and each filter set narrows it. It adds conditions only, so the
 * caller picks the columns, the order and the page.
 */
export function narrowToTaskList(
  query: SelectQueryBuilder<TaskOrmEntity>,
  filter: TaskListFilter,
): SelectQueryBuilder<TaskOrmEntity> {
  if (filter.projectId) query.andWhere('task.projectId = :projectId', filter);
  if (filter.milestoneId) query.andWhere('task.milestoneId = :milestoneId', filter);
  if (filter.dueFrom) query.andWhere('task.dueDate >= :dueFrom', filter);
  if (filter.dueTo) query.andWhere('task.dueDate <= :dueTo', filter);
  if (filter.statuses) {
    query.andWhere('task.status IN (:...statuses)', { statuses: filter.statuses });
  }
  if (filter.blocked !== undefined) {
    query.andWhere(
      filter.blocked ? 'task.blockedReason IS NOT NULL' : 'task.blockedReason IS NULL',
    );
  }
  if (filter.blockedOrDoing !== undefined) {
    const either = `(task.blockedReason IS NOT NULL OR task.status = 'doing')`;
    query.andWhere(filter.blockedOrDoing ? either : `NOT ${either}`);
  }
  if (filter.awaitingTriage !== undefined) {
    // CHK_task_triage: only an agent's task is ever untriaged.
    query.andWhere(
      filter.awaitingTriage
        ? 'task.triagedAt IS NULL AND task.status <> :doneStatus'
        : 'NOT (task.triagedAt IS NULL AND task.status <> :doneStatus)',
      { doneStatus: DONE_TASK_STATUS },
    );
  }
  if (filter.sessionId) {
    query.andWhere(
      `task.id IN (SELECT link."taskId" FROM task_session link
                      WHERE link."organizationId" = task."organizationId"
                        AND link."sessionId" = :sessionId)`,
      filter,
    );
  }
  if (filter.todo) onTodoDay(query, filter.todo);
  return query;
}

/**
 * `todoReasonsOf` (`@oppenheimer/shared/plan`) in SQL: a task it gives any
 * reason, and no other; the integration spec holds the two to the same
 * answer. Every branch starts from a due or a TODO date, so the day reads
 * through IDX_task_due and IDX_task_focus, never the whole board. On a day
 * before today nothing open comes along, so those branches are left out
 * rather than compared in the database.
 */
function onTodoDay(query: SelectQueryBuilder<TaskOrmEntity>, todo: TodoDayFilter): void {
  const upcoming = todo.day >= todo.today;
  // Ticked done on the day, in the reader's zone.
  const doneThatDay = `(task.status = :doneStatus
      AND task.completedAt >= (CAST(:todoDay AS date)::timestamp AT TIME ZONE :todoZone)
      AND task.completedAt < ((CAST(:todoDay AS date) + 1)::timestamp AT TIME ZONE :todoZone))`;
  const carried = upcoming ? `(task.status <> :doneStatus OR ${doneThatDay})` : doneThatDay;
  const overdue = upcoming
    ? `((task.status <> :doneStatus AND task.dueDate < CAST(:todoToday AS date)) OR ${doneThatDay})`
    : doneThatDay;
  query.andWhere(
    `NOT task.offTodo AND (
        task.dueDate = CAST(:todoDay AS date)
        OR task.focusDate = CAST(:todoDay AS date)
        OR (task.focusDate < CAST(:todoDay AS date) AND ${carried})
        OR (task.dueDate < CAST(:todoDay AS date) AND ${overdue}))`,
    {
      todoDay: todo.day,
      todoToday: todo.today,
      todoZone: todo.timeZone,
      doneStatus: DONE_TASK_STATUS,
    },
  );
}
