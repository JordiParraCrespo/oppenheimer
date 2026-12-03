import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { AppError } from '@oppenheimer/backend-core';
import type { AggregateID } from '@oppenheimer/backend-ddd';
import { BotErrors } from '../../../bots/domain/bots.errors';
import { BotGroupChatMembersResolver } from '../../application/bot-group-chat-members.resolver';
import { BotGroupChatRoomResolver } from '../../application/bot-group-chat-room.resolver';
import { BOT_GROUP_CHAT_REPOSITORY } from '../../bots-chat.di-tokens';
import type { BotGroupChatRepositoryPort } from '../../database/bot-group-chat.repository.port';
import { ownerLine } from '../../domain/bot-group-chat.policy';
import { PostBotGroupChatLineCommand } from './post-bot-group-chat-line.command';

/**
 * The person's line in their group chat, naming members only by id and only
 * ones in the room, then the room goes on: the members it names answer
 * first, the rest decide (`BotGroupChatRoomResolver`). Answers the line's id.
 */
@CommandHandler(PostBotGroupChatLineCommand)
export class PostBotGroupChatLineCommandHandler
  implements ICommandHandler<PostBotGroupChatLineCommand, AggregateID>
{
  constructor(
    @Inject(BOT_GROUP_CHAT_REPOSITORY) private readonly chats: BotGroupChatRepositoryPort,
    private readonly members: BotGroupChatMembersResolver,
    private readonly room: BotGroupChatRoomResolver,
  ) {}

  async execute(command: PostBotGroupChatLineCommand): Promise<AggregateID> {
    const { scope, groupChatId, input } = command;
    const chat = await this.members.ownRoom(scope, groupChatId);
    if (input.mentions.some((botId) => !chat.hasMember(botId))) {
      throw new AppError(BotErrors.GROUP_CHAT_MEMBER_INVALID, {
        detail: 'A line names only bots in the room',
      });
    }
    const line = ownerLine({
      organizationId: chat.organizationId,
      groupChatId: chat.id,
      userId: scope.userId,
      content: input.content,
      mentions: input.mentions,
      now: new Date(),
    });
    if (!(await this.chats.insertLine(line))) throw new AppError(BotErrors.GROUP_CHAT_NOT_FOUND);
    await this.room.advance(chat.organizationId, chat.id, command.metadata.correlationId ?? null);
    return line.id;
  }
}
