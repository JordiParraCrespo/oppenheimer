import { Injectable } from '@nestjs/common';
import type { BotConversation } from '../queries/find-bot-conversation/find-bot-conversation.query-handler';
import { BotConversationResponseDto } from './bot-message.response.dto';
import { BotMessageResponseMapper } from './bot-message-response.mapper';
import { BotTurnResponseMapper } from './bot-turn-response.mapper';

/** A page of a bot's chat: its messages, their turns and what the console counts by. */
@Injectable()
export class BotConversationResponseMapper {
  constructor(
    private readonly messages: BotMessageResponseMapper,
    private readonly turns: BotTurnResponseMapper,
  ) {}

  toResponse(conversation: BotConversation): BotConversationResponseDto {
    const dto = new BotConversationResponseDto();
    dto.messages = conversation.messages.map((message) => this.messages.toResponse(message));
    dto.hasOlder = conversation.hasOlder;
    dto.turns = conversation.turns.map((turn) => this.turns.toResponse(turn));
    dto.messageCount = conversation.messageCount;
    dto.storedTextBlocks = Object.fromEntries(conversation.storedTextBlocks);
    return dto;
  }
}
