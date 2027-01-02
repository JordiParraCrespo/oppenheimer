import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { Clock, requireFound } from '@oppenheimer/backend-core';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import { BotMemoryFactNotFoundError } from '../../application/bot-errors.factory';
import { BOT_MEMORY_FACT_REPOSITORY } from '../../bots.di-tokens';
import type { BotMemoryFactRepositoryPort } from '../../database/bot-memory-fact.repository.port';
import { userActor } from '../../domain/bot.types';
import { UpdateBotMemoryFactCommand } from './update-bot-memory-fact.command';

/**
 * Reword a fact, keep it in mind or for lookup, or share it with every bot of
 * its owner; whoever rewords it becomes its source.
 */
@CommandHandler(UpdateBotMemoryFactCommand)
export class UpdateBotMemoryFactCommandHandler
  implements ICommandHandler<UpdateBotMemoryFactCommand, AggregateID>
{
  constructor(
    @Inject(BOT_MEMORY_FACT_REPOSITORY)
    private readonly memory: BotMemoryFactRepositoryPort,
    private readonly clock: Clock,
  ) {}

  async execute(command: UpdateBotMemoryFactCommand): Promise<AggregateID> {
    const { scope, botId, factId } = command;
    const fact = requireFound(
      await this.memory.findOneById(scope, botId, factId),
      BotMemoryFactNotFoundError,
      { detail: `No memory fact with id ${factId}` },
    );
    fact.edit(command.change, userActor(scope.userId), this.clock.now().toDate());
    if ((await this.memory.save(fact)) === 'missing') {
      throw new BotMemoryFactNotFoundError();
    }
    return fact.id;
  }
}
