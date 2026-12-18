import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { AppError } from '@oppenheimer/backend-core';
import { BOT_HOME_BUNDLES, BOT_REPOSITORY } from '../../bots.di-tokens';
import type { BotRepositoryPort } from '../../database/bot.repository.port';
import { BotErrors } from '../../domain/bots.errors';
import type { BotHomeBundlesPort } from '../../infrastructure/bot-home-bundles.port';
import { FindBotHomeQuery, type FoundBotHome } from './find-bot-home.query';

/**
 * The bundle a host lays a moved home out from, or checks its own history
 * against before a turn. Only the bot's current home host may read it: the
 * old one, once the home has moved, is "not found".
 */
@QueryHandler(FindBotHomeQuery)
export class FindBotHomeQueryHandler implements IQueryHandler<FindBotHomeQuery, FoundBotHome> {
  constructor(
    @Inject(BOT_REPOSITORY)
    private readonly bots: BotRepositoryPort,
    @Inject(BOT_HOME_BUNDLES)
    private readonly bundles: BotHomeBundlesPort,
  ) {}

  async execute({ hostId, botId, known }: FindBotHomeQuery): Promise<FoundBotHome> {
    const found = await this.bots.findForHomeHost(hostId, botId);
    if (found.isNone()) throw new AppError(BotErrors.NOT_FOUND);
    const id = found.unwrap().id;
    const digest = await this.bundles.digest(id);
    if (known && digest === known) return { kind: 'unchanged' };
    const bundle = await this.bundles.find(id);
    return bundle ? { kind: 'bundle', bundle, digest } : { kind: 'none' };
  }
}
