import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { BOT_REPOSITORY } from '../../bots.di-tokens';
import type { BotRepositoryPort, SoleBotsByName } from '../../database/bot.repository.port';
import { FindSoleBotsByNameQuery } from './find-sole-bots-by-name.query';

/** No route of its own: a channel matches the names in a batch of messages through it. */
@QueryHandler(FindSoleBotsByNameQuery)
export class FindSoleBotsByNameQueryHandler
  implements IQueryHandler<FindSoleBotsByNameQuery, SoleBotsByName>
{
  constructor(
    @Inject(BOT_REPOSITORY)
    private readonly bots: BotRepositoryPort,
  ) {}

  async execute(query: FindSoleBotsByNameQuery): Promise<SoleBotsByName> {
    return this.bots.findSoleByNames(query.scope, query.names, query.createdByUserId);
  }
}
