import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { Clock, requireFound } from '@oppenheimer/backend-core';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import { editOverRivals } from '../../application/edit-over-rivals.policy';
import { TaskMilestoneNotFoundError } from '../../application/task-errors.factory';
import { TaskFilingResolver } from '../../application/task-filing.resolver';
import type {
  MilestoneRepositoryPort,
  MilestoneWriteOutcome,
} from '../../database/milestone.repository.port';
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
    private readonly clock: Clock,
  ) {}

  async execute(command: UpdateMilestoneCommand): Promise<AggregateID> {
    const { milestoneId, changes } = command;
    await editOverRivals(`Milestone ${milestoneId}`, changes.expectedVersion, () =>
      this.edit(command),
    );
    return milestoneId;
  }

  private async edit({
    scope,
    actor,
    milestoneId,
    changes,
  }: UpdateMilestoneCommand): Promise<MilestoneWriteOutcome> {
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
    const { name, startDate, targetDate } = changes;
    milestone.edit({ name, startDate, targetDate, projectId }, this.clock.now().toDate());
    return this.milestones.save(milestone);
  }
}
