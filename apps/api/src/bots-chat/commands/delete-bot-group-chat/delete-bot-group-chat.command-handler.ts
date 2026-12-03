import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { AppError } from '@oppenheimer/backend-core';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import { BotErrors } from '../../../bots/domain/bots.errors';
import { BotGroupChatMembersResolver } from '../../application/bot-group-chat-members.resolver';
import { BOT_GROUP_CHAT_REPOSITORY } from '../../bots-chat.di-tokens';
import type { BotGroupChatRepositoryPort } from '../../database/bot-group-chat.repository.port';
import { DeleteBotGroupChatCommand } from './delete-bot-group-chat.command';

/**
 * Deletes a group chat: its lines, and every member's conversation in it with
 * the turns there. The bots stay. Refused while a member is answering there
 * (`BOTS_056`): its turn's row going from under it would strand its bot.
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
    const deleted = await this.chats.delete(chat);
    if (deleted === 'missing') throw new AppError(BotErrors.GROUP_CHAT_NOT_FOUND);
    if (deleted === 'busy') throw new AppError(BotErrors.GROUP_CHAT_BUSY);
    return chat.id;
  }
}
