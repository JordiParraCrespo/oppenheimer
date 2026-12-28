import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { requireTenant } from '@oppenheimer/backend-authz';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import { editOverRivals } from '../../application/edit-over-rivals.policy';
import { TaskFilingResolver } from '../../application/task-filing.resolver';
import type { TaskRepositoryPort } from '../../database/task.repository.port';
import { TaskEntity } from '../../domain/task.entity';
import { TASK_REPOSITORY } from '../../tasks.di-tokens';
import { CreateTaskCommand } from './create-task.command';

/**
 * A new task, filed by the request's project and milestone, at the end of its
 * column. A milestone moved or deleted while the task was being filed is read
 * again, so the task follows it to its project or is refused.
 */
@CommandHandler(CreateTaskCommand)
export class CreateTaskCommandHandler implements ICommandHandler<CreateTaskCommand, AggregateID> {
  constructor(
    @Inject(TASK_REPOSITORY)
    private readonly tasks: TaskRepositoryPort,
    private readonly filing: TaskFilingResolver,
  ) {}

  async execute(command: CreateTaskCommand): Promise<AggregateID> {
    let taskId: AggregateID = '';
    await editOverRivals(`Milestone ${command.input.milestoneId}`, undefined, async () => {
      const outcome = await this.create(command);
      if (outcome === 'milestone-changed') return 'version-conflict';
      taskId = outcome.id;
      return 'saved';
    });
    return taskId;
  }

  private async create({
    scope,
    userId,
    actor,
    origin,
    idempotencyKey,
    input,
  }: CreateTaskCommand): Promise<{ id: AggregateID } | 'milestone-changed'> {
    requireTenant(scope);
    const filed = await this.filing.resolve(scope, {
      projectId: input.projectId,
      milestoneId: input.milestoneId,
    });
    const task = TaskEntity.createNew({
      organizationId: scope.organizationId,
      ...filed,
      status: input.status,
      title: input.title,
      notes: input.notes,
      dueDate: input.dueDate,
      dueTime: input.dueTime,
      focusDate: input.focusDate,
      priority: input.priority,
      createdByUserId: userId,
      actor,
      origin,
      idempotencyKey,
    });
    // `last` names no other task, so the placement cannot be stale.
    const outcome = await this.tasks.insert(task, {
      status: input.status,
      after: { kind: 'last' },
    });
    if (outcome === 'milestone-changed') return outcome;
    return { id: typeof outcome === 'object' ? outcome.existingId : task.id };
  }
}
