import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import { BotGroupChatMembersResolver } from '../../application/bot-group-chat-members.resolver';
import { BOT_GROUP_CHAT_REPOSITORY } from '../../bots-chat.di-tokens';
import type { BotGroupChatRepositoryPort } from '../../database/bot-group-chat.repository.port';
import { DeleteBotGroupChatCommand } from './delete-bot-group-chat.command';

/**
 * Deletes a group chat: its lines, and every member's conversation in it with
 * the turns there. The bots stay; a turn still running in the room ends as one
 * whose conversation is gone.
 */
@CommandHandler(DeleteBotGroupChatCommand)
export class DeleteBotGroupChatCommandHandler
  implements ICommandHandler<DeleteBotGroupChatCommand, AggregateID>
{
  constructor(
    @Inject(BOT_GROUP_CHAT_REPOSITORY) private readonly chats: BotGroupChatRepositoryPort,
    private readonly members: BotGroupChatMembersResolver,
  ) {}

  async execute({ scope, groupChatId }: DeleteBotGroupChatCommand): Promise<AggregateID> {
    const chat = await this.members.ownRoom(scope, groupChatId);
    await this.chats.delete(chat);
    return chat.id;
  }
}
