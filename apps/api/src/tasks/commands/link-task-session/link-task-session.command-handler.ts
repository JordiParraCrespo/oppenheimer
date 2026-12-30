import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { requireFound } from '@oppenheimer/backend-core';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import { TaskNotFoundError, TaskSessionNotFoundError } from '../../application/task-errors.factory';
import type { TaskRepositoryPort } from '../../database/task.repository.port';
import { TASK_REPOSITORY } from '../../tasks.di-tokens';
import { LinkTaskSessionCommand } from './link-task-session.command';

/**
 * Links a session that already exists, under the same attach rule as Start: a task
 * not started moves to In progress if it is still where the person saw it. The
 * session's own workspace key refuses one from another workspace. The person
 * linking one takes up a task an agent made.
 */
@CommandHandler(LinkTaskSessionCommand)
export class LinkTaskSessionCommandHandler
  implements ICommandHandler<LinkTaskSessionCommand, AggregateID>
{
  constructor(
    @Inject(TASK_REPOSITORY)
    private readonly tasks: TaskRepositoryPort,
  ) {}

  async execute(command: LinkTaskSessionCommand): Promise<AggregateID> {
    const { scope, taskId, sessionId } = command;
    const task = requireFound(await this.tasks.findOneById(scope, taskId), TaskNotFoundError, {
      detail: `No task with id ${taskId}`,
    });
    task.actingAs(command.actor).triage(command.origin);
    const outcome = await this.tasks.attach(
      task,
      { sessionId, origin: 'linked', linkedByUserId: command.userId, linkedAt: new Date() },
      command.seenStatus,
    );
    if (outcome === 'session-not-found') {
      throw new TaskSessionNotFoundError({
        detail: `No session with id ${sessionId}`,
      });
    }
    return task.id;
  }
}
