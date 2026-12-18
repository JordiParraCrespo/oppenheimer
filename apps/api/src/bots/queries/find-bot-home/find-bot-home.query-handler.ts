import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { AppError } from '@oppenheimer/backend-core';
import { BOT_HOME_BUNDLES, BOT_REPOSITORY } from '../../bots.di-tokens';
import type { BotRepositoryPort } from '../../database/bot.repository.port';
import { BotErrors } from '../../domain/bots.errors';
import type { BotHomeBundlesPort } from '../../infrastructure/bot-home-bundles.port';
import { FindBotHomeQuery } from './find-bot-home.query';

/**
 * The bundle a host lays a moved home out from. Only the bot's current home
 * host may read it: the old one, once the home has moved, is "not found".
 */
@QueryHandler(FindBotHomeQuery)
export class FindBotHomeQueryHandler
  implements IQueryHandler<FindBotHomeQuery, Buffer | undefined>
{
  constructor(
    @Inject(BOT_REPOSITORY)
    private readonly bots: BotRepositoryPort,
    @Inject(BOT_HOME_BUNDLES)
    private readonly bundles: BotHomeBundlesPort,
  ) {}

  async execute({ hostId, botId }: FindBotHomeQuery): Promise<Buffer | undefined> {
    const found = await this.bots.findForHomeHost(hostId, botId);
    if (found.isNone()) throw new AppError(BotErrors.NOT_FOUND);
    return this.bundles.find(found.unwrap().id);
  }
}
