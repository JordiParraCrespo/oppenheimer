import { Inject } from '@nestjs/common';
import { CommandBus, CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { Clock, requireFound } from '@oppenheimer/backend-core';
import { FIELD_BOUNDS } from '@oppenheimer/shared';
import { CreateSessionCommand } from '../../../sessions/commands/create-session/create-session.command';
import { StartCloudSessionCommand } from '../../../sessions/commands/start-cloud-session/start-cloud-session.command';
import type { SessionCommandResult } from '../../../sessions/domain/session-command.types';
import { TaskNotFoundError } from '../../application/task-errors.factory';
import type { TaskRepositoryPort } from '../../database/task.repository.port';
import { TASK_REPOSITORY } from '../../tasks.di-tokens';
import { StartTaskSessionCommand } from './start-task-session.command';

/**
 * Starts a session for a task, through the same command New session sends, filed
 * under the task's project:
 * `CreateSessionCommand` for a session a host runs or starts (Claude Code's
 * cloud among them), `StartCloudSessionCommand` for one a vendor runs with no
 * host.
 * A person clicked Start, so the session's origin is `person`; that it came from
 * this task is the link's `started`. The session is named after the task's
 * title unless the body names it, so the namer, which renames only a derived
 * title, leaves it.
 *
 * There is no transaction across the two modules. The session's idempotency key is
 * derived from the task and the caller's key, so a retry after the session was
 * made gets it back, and the attach that follows is idempotent on the link's key.
 */
@CommandHandler(StartTaskSessionCommand)
export class StartTaskSessionCommandHandler
  implements ICommandHandler<StartTaskSessionCommand, SessionCommandResult>
{
  constructor(
    @Inject(TASK_REPOSITORY)
    private readonly tasks: TaskRepositoryPort,
    private readonly commandBus: CommandBus,
    private readonly clock: Clock,
  ) {}

  async execute(command: StartTaskSessionCommand): Promise<SessionCommandResult> {
    const { scope, userId, taskId, input } = command;
    const task = requireFound(await this.tasks.findOneById(scope, taskId), TaskNotFoundError, {
      detail: `No task with id ${taskId}`,
    });

    const name = sessionNameOf(task.title);
    const idempotencyKey = command.idempotencyKey
      ? `task:${task.id}:${command.idempotencyKey}`
      : null;
    const result =
      'cloud' in input
        ? await this.commandBus.execute<StartCloudSessionCommand, SessionCommandResult>(
            new StartCloudSessionCommand({
              scope,
              userId,
              input: { ...input.cloud, name: input.cloud.name ?? name, projectId: task.projectId },
              idempotencyKey,
              origin: 'person',
            }),
          )
        : await this.commandBus.execute<CreateSessionCommand, SessionCommandResult>(
            new CreateSessionCommand({
              scope,
              userId,
              input: {
                ...input.session,
                name: input.session.name ?? name,
                projectId: task.projectId,
              },
              idempotencyKey,
              origin: 'person',
            }),
          );

    // The session exists whatever happens next; a link that fails is retried
    // with the same key and finds it.
    const now = this.clock.now().toDate();
    task.actingAs(command.actor).triage(command.origin, now);
    await this.tasks.attach(
      task,
      {
        sessionId: result.sessionId,
        origin: 'started',
        linkedByUserId: userId,
        linkedAt: now,
      },
      input.seenStatus,
    );
    return result;
  }
}

/**
 * The task's title as a session name: whole code points, as many as fit the name's
 * bound in UTF-16 units. The schema counts code points, which are never more, so a
 * rename of it still passes.
 */
function sessionNameOf(title: string): string {
  let name = '';
  for (const point of title.trim()) {
    if (name.length + point.length > FIELD_BOUNDS.displayName.max) break;
    name += point;
  }
  return name.trim();
}
