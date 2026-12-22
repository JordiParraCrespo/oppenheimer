import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { requireFound } from '@oppenheimer/backend-core';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import {
  TaskMilestoneNotFoundError,
  TaskVersionConflictError,
} from '../../application/task-errors.factory';
import { TaskFilingResolver } from '../../application/task-filing.resolver';
import type { MilestoneRepositoryPort } from '../../database/milestone.repository.port';
import { MILESTONE_REPOSITORY } from '../../tasks.di-tokens';
import { UpdateMilestoneCommand } from './update-milestone.command';

/** Renames, retargets or moves a milestone; a move takes its tasks to the new project with it. */
@CommandHandler(UpdateMilestoneCommand)
export class UpdateMilestoneCommandHandler
  implements ICommandHandler<UpdateMilestoneCommand, AggregateID>
{
  constructor(
    @Inject(MILESTONE_REPOSITORY)
    private readonly milestones: MilestoneRepositoryPort,
    private readonly filing: TaskFilingResolver,
  ) {}

  async execute({
    scope,
    actor,
    milestoneId,
    changes,
  }: UpdateMilestoneCommand): Promise<AggregateID> {
    const milestone = requireFound(
      await this.milestones.findOneById(scope, milestoneId),
      TaskMilestoneNotFoundError,
      {
        detail: `No milestone with id ${milestoneId}`,
      },
    );
    const projectId =
      changes.projectId !== undefined && changes.projectId !== milestone.projectId
        ? await this.filing.activeProject(scope, changes.projectId)
        : undefined;
    milestone.actingAs(actor).expectVersion(changes.expectedVersion);
    milestone.edit({
      name: changes.name,
      startDate: changes.startDate,
      targetDate: changes.targetDate,
      projectId,
    });
    const outcome = await this.milestones.save(milestone);
    if (outcome === 'version-conflict') {
      throw new TaskVersionConflictError({
        detail: `Milestone ${milestone.id} is no longer at version ${milestone.expectedVersion}`,
      });
    }
    return milestone.id;
  }
}
