import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { AppError } from '@oppenheimer/backend-core';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import { BotErrors } from '../../../bots/domain/bots.errors';
import { BotGroupChatMembersResolver } from '../../application/bot-group-chat-members.resolver';
import { BOT_GROUP_CHAT_REPOSITORY } from '../../bots-chat.di-tokens';
import type { BotGroupChatRepositoryPort } from '../../database/bot-group-chat.repository.port';
import { UpdateBotGroupChatCommand } from './update-bot-group-chat.command';

/**
 * Renames a group chat, or replaces its members (still the caller's own bots).
 * A bot that leaves takes its part of the room with it; the room's lines stay.
 */
@CommandHandler(UpdateBotGroupChatCommand)
export class UpdateBotGroupChatCommandHandler
  implements ICommandHandler<UpdateBotGroupChatCommand, AggregateID>
{
  constructor(
    @Inject(BOT_GROUP_CHAT_REPOSITORY) private readonly chats: BotGroupChatRepositoryPort,
    private readonly members: BotGroupChatMembersResolver,
  ) {}

  async execute({ scope, groupChatId, input }: UpdateBotGroupChatCommand): Promise<AggregateID> {
    const chat = await this.members.ownRoom(scope, groupChatId);
    if (input.name !== undefined) chat.rename(input.name);
    if (input.botIds !== undefined) {
      await this.members.assertOwnBots(scope, input.botIds);
      chat.seat(input.botIds);
    }
    if ((await this.chats.save(chat)) === 'missing') {
      throw new AppError(BotErrors.GROUP_CHAT_NOT_FOUND);
    }
    return chat.id;
  }
}
