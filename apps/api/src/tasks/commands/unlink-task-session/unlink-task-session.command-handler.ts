import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { requireFound } from '@oppenheimer/backend-core';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import { TaskNotFoundError } from '../../application/task-errors.factory';
import type { TaskRepositoryPort } from '../../database/task.repository.port';
import { TASK_REPOSITORY } from '../../tasks.di-tokens';
import { UnlinkTaskSessionCommand } from './unlink-task-session.command';

/** Takes a session off the task. The task stays where it is, and so does the session. */
@CommandHandler(UnlinkTaskSessionCommand)
export class UnlinkTaskSessionCommandHandler
  implements ICommandHandler<UnlinkTaskSessionCommand, AggregateID>
{
  constructor(
    @Inject(TASK_REPOSITORY)
    private readonly tasks: TaskRepositoryPort,
  ) {}

  async execute({
    scope,
    actor,
    taskId,
    sessionId,
  }: UnlinkTaskSessionCommand): Promise<AggregateID> {
    const task = requireFound(await this.tasks.findOneById(scope, taskId), TaskNotFoundError, {
      detail: `No task with id ${taskId}`,
    });
    await this.tasks.detach(task.actingAs(actor), sessionId);
    return task.id;
  }
}
