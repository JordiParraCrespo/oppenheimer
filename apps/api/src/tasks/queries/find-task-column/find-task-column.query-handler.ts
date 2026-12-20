import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import type { TaskColumnPage, TaskRepositoryPort } from '../../database/task.repository.port';
import { decodeTaskColumnCursor } from '../../domain/task-column-cursor.policy';
import { TASK_REPOSITORY } from '../../tasks.di-tokens';
import { FindTaskColumnQuery } from './find-task-column.query';

/**
 * One page of a board column in board order, walked by rank from the cursor,
 * with how many cards the column holds under the same filters.
 */
@QueryHandler(FindTaskColumnQuery)
export class FindTaskColumnQueryHandler
  implements IQueryHandler<FindTaskColumnQuery, TaskColumnPage>
{
  constructor(
    @Inject(TASK_REPOSITORY)
    private readonly tasks: TaskRepositoryPort,
  ) {}

  async execute({
    scope,
    status,
    filter,
    limit,
    cursor,
  }: FindTaskColumnQuery): Promise<TaskColumnPage> {
    const afterRank = cursor ? decodeTaskColumnCursor(cursor, status) : undefined;
    return this.tasks.findColumnPage(scope, status, filter, limit, afterRank);
  }
}
