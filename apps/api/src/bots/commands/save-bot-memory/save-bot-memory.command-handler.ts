import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { Clock } from '@oppenheimer/backend-core';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import { BOT_MEMORY_FACTS_MAX } from '@oppenheimer/shared';
import {
  BotMemoryConflictError,
  BotMemoryFullError,
  BotNotFoundError,
} from '../../application/bot-errors.factory';
import { BotLookupResolver } from '../../application/bot-lookup.resolver';
import { BOT_MEMORY_FACT_REPOSITORY } from '../../bots.di-tokens';
import type { BotMemoryFactRepositoryPort } from '../../database/bot-memory-fact.repository.port';
import { userActor } from '../../domain/bot.types';
import { factsNamedBy, memoryWritesOf } from '../../domain/memory/memory-save.policy';
import { SaveBotMemoryCommand } from './save-bot-memory.command';

/**
 * Save the memory as the person edited it, as one document: every line they
 * touched, or none. What the bot learned meanwhile in other lines stays.
 */
@CommandHandler(SaveBotMemoryCommand)
export class SaveBotMemoryCommandHandler
  implements ICommandHandler<SaveBotMemoryCommand, AggregateID>
{
  constructor(
    private readonly lookup: BotLookupResolver,
    @Inject(BOT_MEMORY_FACT_REPOSITORY)
    private readonly memory: BotMemoryFactRepositoryPort,
    private readonly clock: Clock,
  ) {}

  async execute({ scope, botId, save }: SaveBotMemoryCommand): Promise<AggregateID> {
    const bot = await this.lookup.bot(scope, botId);
    const by = {
      organizationId: bot.organizationId,
      botId: bot.id,
      actor: userActor(scope.userId),
      now: this.clock.now().toDate(),
    };
    const outcome = await this.memory.saveTogether(
      bot,
      factsNamedBy(save),
      BOT_MEMORY_FACTS_MAX,
      (kept) => memoryWritesOf(save, kept, by),
    );
    if (outcome === 'missing') throw new BotNotFoundError();
    if (outcome === 'full') {
      throw new BotMemoryFullError({
        detail: `A bot keeps at most ${BOT_MEMORY_FACTS_MAX} facts; forget some first`,
      });
    }
    if (outcome !== 'saved') {
      throw new BotMemoryConflictError({
        detail: `${outcome.conflicts.length} of the facts were changed or forgotten since they were read`,
        extensions: { factIds: outcome.conflicts },
      });
    }
    return bot.id;
  }
}
