import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import type { TaskCounts, TaskRepositoryPort } from '../../database/task.repository.port';
import { TASK_REPOSITORY } from '../../tasks.di-tokens';
import { FindTaskCountsQuery } from './find-task-counts.query';

/** The board header's counts, counted by the database under the board's filter. */
@QueryHandler(FindTaskCountsQuery)
export class FindTaskCountsQueryHandler implements IQueryHandler<FindTaskCountsQuery, TaskCounts> {
  constructor(
    @Inject(TASK_REPOSITORY)
    private readonly tasks: TaskRepositoryPort,
  ) {}

  execute({ scope, filter, today }: FindTaskCountsQuery): Promise<TaskCounts> {
    return this.tasks.findCounts(scope, filter, today);
  }
}
