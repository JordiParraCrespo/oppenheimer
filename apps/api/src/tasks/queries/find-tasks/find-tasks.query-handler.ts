import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import type { TaskListPage, TaskRepositoryPort } from '../../database/task.repository.port';
import { decodeTaskListCursor } from '../../domain/task-column-cursor.policy';
import { TASK_REPOSITORY } from '../../tasks.di-tokens';
import { FindTasksQuery } from './find-tasks.query';

/**
 * One page of the tasks the filter keeps, in board order, walked by column
 * and rank from the cursor, with how many match in all.
 */
@QueryHandler(FindTasksQuery)
export class FindTasksQueryHandler implements IQueryHandler<FindTasksQuery, TaskListPage> {
  constructor(
    @Inject(TASK_REPOSITORY)
    private readonly tasks: TaskRepositoryPort,
  ) {}

  async execute({ scope, filter, limit, cursor }: FindTasksQuery): Promise<TaskListPage> {
    const after = cursor ? decodeTaskListCursor(cursor) : undefined;
    return this.tasks.findPage(scope, filter, limit, after);
  }
}
