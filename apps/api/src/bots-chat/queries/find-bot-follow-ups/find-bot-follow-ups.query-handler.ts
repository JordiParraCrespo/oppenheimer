import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { BOT_FOLLOW_UP_STATUSES } from '@oppenheimer/shared';
import type { BotLookupPort } from '../../../bots/application/bot-lookup.port';
import { BOT_LOOKUP } from '../../../bots/bots.di-tokens';
import { BOT_FOLLOW_UP_REPOSITORY } from '../../bots-chat.di-tokens';
import type {
  BotFollowUpPage,
  BotFollowUpRepositoryPort,
} from '../../database/bot-follow-up.repository.port';
import { decodeBotListCursor } from '../../domain/bot-list-cursor.policy';
import { FindBotFollowUpsQuery } from './find-bot-follow-ups.query';

/**
 * One page of a bot's follow-ups in one status, newest first, walked by key
 * from the cursor, with how many it has in that status. A bot in another
 * workspace is `BOTS_001`.
 */
@QueryHandler(FindBotFollowUpsQuery)
export class FindBotFollowUpsQueryHandler
  implements IQueryHandler<FindBotFollowUpsQuery, BotFollowUpPage>
{
  constructor(
    @Inject(BOT_LOOKUP) private readonly lookup: BotLookupPort,
    @Inject(BOT_FOLLOW_UP_REPOSITORY) private readonly followUps: BotFollowUpRepositoryPort,
  ) {}

  async execute({
    scope,
    botId,
    status,
    limit,
    cursor,
  }: FindBotFollowUpsQuery): Promise<BotFollowUpPage> {
    const after = cursor ? decodeBotListCursor(cursor, status, BOT_FOLLOW_UP_STATUSES) : undefined;
    const bot = await this.lookup.bot(scope, botId);
    return this.followUps.findPage(bot.organizationId, bot.id, status, limit, after);
  }
}
