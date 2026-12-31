import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { requireFound } from '@oppenheimer/backend-core';
import { BotsChatMessageNotFoundError } from '../../application/bots-chat-errors.factory';
import { BOT_MESSAGE_REPOSITORY } from '../../bots-chat.di-tokens';
import type { BotMessageRepositoryPort } from '../../database/bot-message.repository.port';
import type { BotMessageEntity } from '../../domain/messages/bot-message.entity';
import { FindBotMessageQuery } from './find-bot-message.query';

/** One message of a bot's chat in the caller's workspace: what a reaction to it answers with. */
@QueryHandler(FindBotMessageQuery)
export class FindBotMessageQueryHandler
  implements IQueryHandler<FindBotMessageQuery, BotMessageEntity>
{
  constructor(
    @Inject(BOT_MESSAGE_REPOSITORY) private readonly messages: BotMessageRepositoryPort,
  ) {}

  async execute({ scope, botId, messageId }: FindBotMessageQuery): Promise<BotMessageEntity> {
    return requireFound(
      await this.messages.findOne(scope, botId, messageId),
      BotsChatMessageNotFoundError,
    );
  }
}
