import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { BOT_REPOSITORY } from '../../bots.di-tokens';
import type { BotListPage, BotRepositoryPort } from '../../database/bot.repository.port';
import { FindBotsQuery } from './find-bots.query';

/**
 * One page of the workspace's bots in the Employees order (groups by
 * position, then Ungrouped), narrowed by name, ids or maker.
 */
@QueryHandler(FindBotsQuery)
export class FindBotsQueryHandler implements IQueryHandler<FindBotsQuery, BotListPage> {
  constructor(
    @Inject(BOT_REPOSITORY)
    private readonly bots: BotRepositoryPort,
  ) {}

  async execute({ scope, filter, page, limit }: FindBotsQuery): Promise<BotListPage> {
    return this.bots.findPage(scope, filter, (page - 1) * limit, limit);
  }
}
