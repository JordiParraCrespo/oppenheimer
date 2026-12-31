import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { Clock, requireFound } from '@oppenheimer/backend-core';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import { editOverRivals } from '../../application/edit-over-rivals.policy';
import { followMilestone } from '../../application/follow-milestone.policy';
import { TaskNotFoundError } from '../../application/task-errors.factory';
import { TaskFilingResolver } from '../../application/task-filing.resolver';
import type { TaskRepositoryPort, TaskSaveOutcome } from '../../database/task.repository.port';
import { TASK_REPOSITORY } from '../../tasks.di-tokens';
import { UpdateTaskCommand } from './update-task.command';

/**
 * Changes what a person edits in the task dialog. Its column is a move, not an
 * edit; filing it under another project or milestone goes through the same rules as
 * creating it. The person giving a TODO day to a task an agent made takes it up.
 */
@CommandHandler(UpdateTaskCommand)
export class UpdateTaskCommandHandler implements ICommandHandler<UpdateTaskCommand, AggregateID> {
  constructor(
    @Inject(TASK_REPOSITORY)
    private readonly tasks: TaskRepositoryPort,
    private readonly filing: TaskFilingResolver,
    private readonly clock: Clock,
  ) {}

  async execute(command: UpdateTaskCommand): Promise<AggregateID> {
    const { taskId, changes } = command;
    await editOverRivals(`Task ${taskId}`, changes.expectedVersion, () =>
      followMilestone(() => this.edit(command)),
    );
    return taskId;
  }

  private async edit({
    scope,
    actor,
    origin,
    taskId,
    changes,
  }: UpdateTaskCommand): Promise<TaskSaveOutcome> {
    const task = requireFound(await this.tasks.findOneById(scope, taskId), TaskNotFoundError, {
      detail: `No task with id ${taskId}`,
    });
    task.actingAs(actor).expectVersion(changes.expectedVersion);
    const now = this.clock.now().toDate();
    task.edit(
      {
        title: changes.title,
        notes: changes.notes,
        dueDate: changes.dueDate,
        dueTime: changes.dueTime,
        focusDate: changes.focusDate,
        offTodo: changes.offTodo,
        priority: changes.priority,
      },
      now,
    );
    // Giving it a TODO day takes up a task an agent made.
    if (changes.focusDate) task.triage(origin, now);
    const refiled = changes.projectId !== undefined || changes.milestoneId !== undefined;
    const filed = refiled
      ? await this.filing.resolve(
          scope,
          { projectId: changes.projectId, milestoneId: changes.milestoneId },
          { projectId: task.projectId, milestoneId: task.milestoneId },
        )
      : null;
    // Read again: Analytics takes a task's project from its last change, by time
    // and then by a random id, so a move dated with the edit above would half the
    // time leave the task counted under the project it left.
    const filedAt = this.clock.now().toDate();
    if (filed) task.file(filed.projectId, filed.milestoneId, filedAt);
    if (changes.blockedReason !== undefined) task.block(changes.blockedReason, filedAt);
    return this.tasks.saveFields(task);
  }
}
