import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { requireTenant } from '@oppenheimer/backend-authz';
import { Clock } from '@oppenheimer/backend-core';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import { TaskFilingResolver } from '../../application/task-filing.resolver';
import type { MilestoneRepositoryPort } from '../../database/milestone.repository.port';
import { MilestoneEntity } from '../../domain/milestone.entity';
import { MILESTONE_REPOSITORY } from '../../tasks.di-tokens';
import { CreateMilestoneCommand } from './create-milestone.command';

/** A milestone for an active project. */
@CommandHandler(CreateMilestoneCommand)
export class CreateMilestoneCommandHandler
  implements ICommandHandler<CreateMilestoneCommand, AggregateID>
{
  constructor(
    @Inject(MILESTONE_REPOSITORY)
    private readonly milestones: MilestoneRepositoryPort,
    private readonly filing: TaskFilingResolver,
    private readonly clock: Clock,
  ) {}

  async execute({
    scope,
    userId,
    actor,
    idempotencyKey,
    input,
  }: CreateMilestoneCommand): Promise<AggregateID> {
    requireTenant(scope);
    const milestone = MilestoneEntity.createNew({
      organizationId: scope.organizationId,
      projectId: await this.filing.activeProject(scope, input.projectId),
      name: input.name,
      startDate: input.startDate ?? null,
      targetDate: input.targetDate ?? null,
      createdByUserId: userId,
      actor,
      idempotencyKey,
      now: this.clock.now().toDate(),
    });
    const outcome = await this.milestones.insert(milestone);
    return typeof outcome === 'object' ? outcome.existingId : milestone.id;
  }
}
