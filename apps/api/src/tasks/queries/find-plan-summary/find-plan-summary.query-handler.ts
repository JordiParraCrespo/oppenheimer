import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { type ProjectPlanSummary, summarizePlan } from '@oppenheimer/shared/plan';
import type { MilestoneRepositoryPort } from '../../database/milestone.repository.port';
import type { TaskRepositoryPort } from '../../database/task.repository.port';
import { milestoneSummaryOf } from '../../domain/milestone-summary.factory';
import { MILESTONE_REPOSITORY, TASK_REPOSITORY } from '../../tasks.di-tokens';
import { FindPlanSummaryQuery } from './find-plan-summary.query';

/** Reads the caller's tasks' summary columns and milestones and hands them to the shared summary, nothing more. */
@QueryHandler(FindPlanSummaryQuery)
export class FindPlanSummaryQueryHandler
  implements IQueryHandler<FindPlanSummaryQuery, ProjectPlanSummary[]>
{
  constructor(
    @Inject(TASK_REPOSITORY)
    private readonly tasks: TaskRepositoryPort,
    @Inject(MILESTONE_REPOSITORY)
    private readonly milestones: MilestoneRepositoryPort,
  ) {}

  async execute({ scope, projectId, today }: FindPlanSummaryQuery): Promise<ProjectPlanSummary[]> {
    const [tasks, milestones] = await Promise.all([
      this.tasks.findSummaryTasks(scope, { projectId }),
      this.milestones.findAll(scope, { projectId }),
    ]);
    return summarizePlan(
      tasks,
      milestones.map((milestone) => milestoneSummaryOf(milestone)),
      today,
    );
  }
}
