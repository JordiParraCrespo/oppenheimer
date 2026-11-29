import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import type { BotLookupPort } from '../../../bots/application/bot-lookup.port';
import { BOT_LOOKUP } from '../../../bots/bots.di-tokens';
import { BOT_FOLLOW_UP_REPOSITORY } from '../../bots-chat.di-tokens';
import type { BotFollowUpRepositoryPort } from '../../database/bot-follow-up.repository.port';
import type { BotFollowUpEntity } from '../../domain/bot-follow-up.entity';
import { FindBotFollowUpsQuery } from './find-bot-follow-ups.query';

/** How many follow-ups the list reads: the active ones, then the newest ended. */
const FOLLOW_UPS_LIMIT = 50;

/** A bot's follow-ups, the active first. A bot in another workspace is `BOTS_001`. */
@QueryHandler(FindBotFollowUpsQuery)
export class FindBotFollowUpsQueryHandler
  implements IQueryHandler<FindBotFollowUpsQuery, BotFollowUpEntity[]>
{
  constructor(
    @Inject(BOT_LOOKUP) private readonly lookup: BotLookupPort,
    @Inject(BOT_FOLLOW_UP_REPOSITORY) private readonly followUps: BotFollowUpRepositoryPort,
  ) {}

  async execute({ scope, botId }: FindBotFollowUpsQuery): Promise<BotFollowUpEntity[]> {
    const bot = await this.lookup.bot(scope, botId);
    return this.followUps.findForBot(bot.organizationId, bot.id, FOLLOW_UPS_LIMIT);
  }
}
