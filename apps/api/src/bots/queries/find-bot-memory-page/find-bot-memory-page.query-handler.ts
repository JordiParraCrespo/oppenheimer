import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { type ListPage, listPageRequestOf } from '../../../config/list-page';
import { BotLookupResolver } from '../../application/bot-lookup.resolver';
import { botMemoryCursor } from '../../application/memory/bot-memory-cursor.policy';
import { BOT_MEMORY_FACT_REPOSITORY } from '../../bots.di-tokens';
import type { BotMemoryFactRepositoryPort } from '../../database/bot-memory-fact.repository.port';
import type { BotMemoryFactEntity } from '../../domain/memory/bot-memory-fact.entity';
import { FindBotMemoryPageQuery } from './find-bot-memory-page.query';

/** Settings → Memory: one page of what the bot remembers. */
@QueryHandler(FindBotMemoryPageQuery)
export class FindBotMemoryPageQueryHandler
  implements IQueryHandler<FindBotMemoryPageQuery, ListPage<BotMemoryFactEntity>>
{
  constructor(
    private readonly lookup: BotLookupResolver,
    @Inject(BOT_MEMORY_FACT_REPOSITORY) private readonly memory: BotMemoryFactRepositoryPort,
  ) {}

  async execute({
    scope,
    botId,
    page,
  }: FindBotMemoryPageQuery): Promise<ListPage<BotMemoryFactEntity>> {
    const request = listPageRequestOf(page, botMemoryCursor);
    await this.lookup.bot(scope, botId);
    return this.memory.findPageForBot(scope, botId, request);
  }
}
