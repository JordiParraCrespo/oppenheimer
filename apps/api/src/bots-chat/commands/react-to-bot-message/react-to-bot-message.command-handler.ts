import { Inject } from '@nestjs/common';
import { CommandHandler, type ICommandHandler } from '@nestjs/cqrs';
import { requireFound } from '@oppenheimer/backend-core';
import {
  BotsChatMessageNotFoundError,
  BotsChatMessageNotReactableError,
} from '../../application/bots-chat-errors.factory';
import { BOT_MESSAGE_REPOSITORY } from '../../bots-chat.di-tokens';
import type { BotMessageRepositoryPort } from '../../database/bot-message.repository.port';
import type { BotMessageEntity } from '../../domain/messages/bot-message.entity';
import { ReactToBotMessageCommand } from './react-to-bot-message.command';

/**
 * You react to a message of yours or of the bot's: one emoji, replacing the
 * one before, or none. The bot is not woken by it.
 */
@CommandHandler(ReactToBotMessageCommand)
export class ReactToBotMessageCommandHandler
  implements ICommandHandler<ReactToBotMessageCommand, BotMessageEntity>
{
  constructor(
    @Inject(BOT_MESSAGE_REPOSITORY) private readonly messages: BotMessageRepositoryPort,
  ) {}

  async execute({
    scope,
    botId,
    messageId,
    emoji,
  }: ReactToBotMessageCommand): Promise<BotMessageEntity> {
    const message = requireFound(
      await this.messages.findOne(scope, botId, messageId),
      BotsChatMessageNotFoundError,
    );
    if (!message.reactable) throw new BotsChatMessageNotReactableError();
    if (message.reaction === emoji) return message;
    message.react(emoji);
    await this.messages.saveReaction(message);
    return message;
  }
}
