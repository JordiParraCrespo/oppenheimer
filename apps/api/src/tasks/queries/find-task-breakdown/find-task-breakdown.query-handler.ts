import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import type { TaskBreakdown, TaskRepositoryPort } from '../../database/task.repository.port';
import { TASK_REPOSITORY } from '../../tasks.di-tokens';
import { FindTaskBreakdownQuery } from './find-task-breakdown.query';

/** The workspace's tasks counted per project and per milestone by the database. */
@QueryHandler(FindTaskBreakdownQuery)
export class FindTaskBreakdownQueryHandler
  implements IQueryHandler<FindTaskBreakdownQuery, TaskBreakdown>
{
  constructor(
    @Inject(TASK_REPOSITORY)
    private readonly tasks: TaskRepositoryPort,
  ) {}

  execute({ scope }: FindTaskBreakdownQuery): Promise<TaskBreakdown> {
    return this.tasks.findBreakdown(scope);
  }
}
