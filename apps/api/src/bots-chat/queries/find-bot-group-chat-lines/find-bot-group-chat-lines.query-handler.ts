import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { BotGroupChatMembersResolver } from '../../application/bot-group-chat-members.resolver';
import { BOT_GROUP_CHAT_REPOSITORY } from '../../bots-chat.di-tokens';
import type { BotGroupChatRepositoryPort } from '../../database/bot-group-chat.repository.port';
import {
  type BotGroupChatLinesPage,
  FindBotGroupChatLinesQuery,
} from './find-bot-group-chat-lines.query';

/**
 * A page of one of the caller's rooms, newest first, one line more read than
 * answered to know whether older ones are left; and the members with a turn
 * queued or running in it.
 */
@QueryHandler(FindBotGroupChatLinesQuery)
export class FindBotGroupChatLinesQueryHandler
  implements IQueryHandler<FindBotGroupChatLinesQuery, BotGroupChatLinesPage>
{
  constructor(
    @Inject(BOT_GROUP_CHAT_REPOSITORY) private readonly chats: BotGroupChatRepositoryPort,
    private readonly members: BotGroupChatMembersResolver,
  ) {}

  async execute(query: FindBotGroupChatLinesQuery): Promise<BotGroupChatLinesPage> {
    const chat = await this.members.ownRoom(query.scope, query.groupChatId);
    const read = await this.chats.findLines(
      chat.organizationId,
      chat.id,
      query.before,
      query.limit + 1,
    );
    const turns = await this.chats.findTurns(chat.organizationId, chat.id);
    return {
      newestFirst: read.slice(0, query.limit),
      hasMore: read.length > query.limit,
      workingBotIds: turns
        .filter((turn) => turn.working && chat.hasMember(turn.botId))
        .map((turn) => turn.botId),
    };
  }
}
