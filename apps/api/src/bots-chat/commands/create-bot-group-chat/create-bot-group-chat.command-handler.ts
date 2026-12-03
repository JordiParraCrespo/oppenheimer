import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { requireTenant } from '@oppenheimer/backend-authz';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import { BotGroupChatMembersResolver } from '../../application/bot-group-chat-members.resolver';
import { BOT_GROUP_CHAT_REPOSITORY } from '../../bots-chat.di-tokens';
import type { BotGroupChatRepositoryPort } from '../../database/bot-group-chat.repository.port';
import { BotGroupChatEntity } from '../../domain/bot-group-chat.entity';
import { CreateBotGroupChatCommand } from './create-bot-group-chat.command';

/**
 * A group chat of the caller's own bots, in the order given: each one a bot
 * of the workspace the caller made (`BotGroupChatMembersResolver`), since a
 * bot answers only its maker.
 */
@CommandHandler(CreateBotGroupChatCommand)
export class CreateBotGroupChatCommandHandler
  implements ICommandHandler<CreateBotGroupChatCommand, AggregateID>
{
  constructor(
    @Inject(BOT_GROUP_CHAT_REPOSITORY) private readonly chats: BotGroupChatRepositoryPort,
    private readonly members: BotGroupChatMembersResolver,
  ) {}

  async execute({ scope, input }: CreateBotGroupChatCommand): Promise<AggregateID> {
    requireTenant(scope);
    await this.members.assertOwnBots(scope, input.botIds);
    const chat = BotGroupChatEntity.createNew({
      organizationId: scope.organizationId,
      createdByUserId: scope.userId,
      name: input.name,
      memberIds: input.botIds,
      now: new Date(),
    });
    await this.chats.insert(chat);
    return chat.id;
  }
}
