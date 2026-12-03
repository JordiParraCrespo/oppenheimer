import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { BOT_GROUP_CHAT_REPOSITORY } from '../../bots-chat.di-tokens';
import type { BotGroupChatRepositoryPort } from '../../database/bot-group-chat.repository.port';
import type { BotGroupChatEntity } from '../../domain/bot-group-chat.entity';
import { FindBotGroupChatsQuery } from './find-bot-group-chats.query';

/** How many rooms the sidebar reads. */
const GROUP_CHATS_LIMIT = 200;

/** The workspace's group chats, the one with the latest line first. */
@QueryHandler(FindBotGroupChatsQuery)
export class FindBotGroupChatsQueryHandler
  implements IQueryHandler<FindBotGroupChatsQuery, BotGroupChatEntity[]>
{
  constructor(
    @Inject(BOT_GROUP_CHAT_REPOSITORY) private readonly chats: BotGroupChatRepositoryPort,
  ) {}

  execute({ scope }: FindBotGroupChatsQuery): Promise<BotGroupChatEntity[]> {
    return this.chats.findAll(scope, GROUP_CHATS_LIMIT);
  }
}
