import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { requireFound } from '@oppenheimer/backend-core';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import type { MoveTaskDto } from '@oppenheimer/shared';
import {
  TaskNotFoundError,
  TaskStalePositionError,
  TaskVersionConflictError,
} from '../../application/task-errors.factory';
import type { TaskPlacement, TaskRepositoryPort } from '../../database/task.repository.port';
import { TASK_REPOSITORY } from '../../tasks.di-tokens';
import { MoveTaskCommand } from './move-task.command';

function placementOf(move: MoveTaskDto): TaskPlacement['after'] {
  if (move.position === 'end') return { kind: 'last' };
  return move.afterTaskId ? { kind: 'task', taskId: move.afterTaskId } : { kind: 'first' };
}

/**
 * Into a column, first, last, or directly after another of its tasks. Ticking a card done
 * is a move to the top of Done, and unticking one a move to the top of To do.
 */
@CommandHandler(MoveTaskCommand)
export class MoveTaskCommandHandler implements ICommandHandler<MoveTaskCommand, AggregateID> {
  constructor(
    @Inject(TASK_REPOSITORY)
    private readonly tasks: TaskRepositoryPort,
  ) {}

  async execute({ scope, actor, taskId, move }: MoveTaskCommand): Promise<AggregateID> {
    const task = requireFound(await this.tasks.findOneById(scope, taskId), TaskNotFoundError, {
      detail: `No task with id ${taskId}`,
    });
    task.actingAs(actor).expectVersion(move.expectedVersion);
    const outcome = await this.tasks.move(task, {
      status: move.status,
      after: placementOf(move),
    });
    if (outcome === 'stale-position') {
      throw new TaskStalePositionError({
        detail: `Task ${move.afterTaskId} is not in ${move.status}`,
      });
    }
    if (outcome === 'version-conflict') {
      throw new TaskVersionConflictError({
        detail: `Task ${task.id} is no longer at version ${task.expectedVersion}`,
      });
    }
    return task.id;
  }
}
