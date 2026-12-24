import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { requireFound } from '@oppenheimer/backend-core';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import { TaskLabelNotFoundError } from '../../application/task-label-errors.factory';
import type { TaskLabelRepositoryPort } from '../../database/task-label.repository.port';
import { TASK_LABEL_REPOSITORY } from '../../tasks.di-tokens';
import { UpdateTaskLabelCommand } from './update-task-label.command';

/** `PATCH /task-labels/:id`: the fields the request names; the others stay. */
@CommandHandler(UpdateTaskLabelCommand)
export class UpdateTaskLabelCommandHandler
  implements ICommandHandler<UpdateTaskLabelCommand, AggregateID>
{
  constructor(
    @Inject(TASK_LABEL_REPOSITORY)
    private readonly labels: TaskLabelRepositoryPort,
  ) {}

  async execute({ scope, labelId, changes }: UpdateTaskLabelCommand): Promise<AggregateID> {
    const detail = `No label with id ${labelId}`;
    const label = requireFound(
      await this.labels.findOneById(scope, labelId),
      TaskLabelNotFoundError,
      { detail },
    );
    label.edit(changes);
    if (!(await this.labels.save(label))) throw new TaskLabelNotFoundError({ detail });
    return label.id;
  }
}
