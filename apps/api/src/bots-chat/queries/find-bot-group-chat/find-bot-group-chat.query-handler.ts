import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { BotGroupChatMembersResolver } from '../../application/bot-group-chat-members.resolver';
import type { BotGroupChatEntity } from '../../domain/bot-group-chat.entity';
import { FindBotGroupChatQuery } from './find-bot-group-chat.query';

/** One of the caller's group chats; `BOTS_054` for any other. */
@QueryHandler(FindBotGroupChatQuery)
export class FindBotGroupChatQueryHandler
  implements IQueryHandler<FindBotGroupChatQuery, BotGroupChatEntity>
{
  constructor(private readonly members: BotGroupChatMembersResolver) {}

  execute({ scope, groupChatId }: FindBotGroupChatQuery): Promise<BotGroupChatEntity> {
    return this.members.ownRoom(scope, groupChatId);
  }
}
