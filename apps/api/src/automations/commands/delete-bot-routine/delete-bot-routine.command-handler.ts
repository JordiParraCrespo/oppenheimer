import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { Clock } from '@oppenheimer/backend-core';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import { AutomationVersionConflictError } from '../../application/automation-errors.factory';
import { BotRoutineResolver } from '../../application/routines/bot-routine.resolver';
import { AUTOMATION_REPOSITORY } from '../../automations.di-tokens';
import type { AutomationRepositoryPort } from '../../database/automation.repository.port';
import { DeleteBotRoutineCommand } from './delete-bot-routine.command';

/** Delete a bot's routine: a tombstone, as any automation's. Its triggers stop; its runs are kept. */
@CommandHandler(DeleteBotRoutineCommand)
export class DeleteBotRoutineCommandHandler
  implements ICommandHandler<DeleteBotRoutineCommand, AggregateID>
{
  constructor(
    private readonly routines: BotRoutineResolver,
    @Inject(AUTOMATION_REPOSITORY)
    private readonly automations: AutomationRepositoryPort,
    private readonly clock: Clock,
  ) {}

  async execute(command: DeleteBotRoutineCommand): Promise<AggregateID> {
    const routine = await this.routines.require(command.scope, command.botId, command.routineId);
    routine.delete(this.clock.now().toDate());
    if ((await this.automations.save(routine, routine.version)) === 'conflict') {
      throw new AutomationVersionConflictError();
    }
    return routine.id;
  }
}
