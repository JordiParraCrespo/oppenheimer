import { Inject, Injectable } from '@nestjs/common';
import { BOT_CONVERSATION_REPOSITORY, BOT_GROUP_CHAT_REPOSITORY } from '../bots-chat.di-tokens';
import type { BotConversationRepositoryPort } from '../database/bot-conversation.repository.port';
import type { BotGroupChatRepositoryPort } from '../database/bot-group-chat.repository.port';
import type { BotTurnEntity } from '../domain/bot-turn.entity';

/**
 * Whether a turn still has somewhere to answer: the console chat always does;
 * a group chat's turn while its room is there; a channel's conversation
 * (Telegram, WhatsApp, Slack) only while its account is still connected,
 * since its answer is sent there. A turn with nowhere to answer ends without
 * running.
 */
@Injectable()
export class BotTurnChannelPolicy {
  constructor(
    @Inject(BOT_CONVERSATION_REPOSITORY)
    private readonly conversations: BotConversationRepositoryPort,
    @Inject(BOT_GROUP_CHAT_REPOSITORY) private readonly groupChats: BotGroupChatRepositoryPort,
  ) {}

  async answerable(turn: BotTurnEntity): Promise<boolean> {
    if (turn.inConsole) return true;
    if (turn.origin === 'group_chat') {
      return (
        (await this.groupChats.findByConversation(turn.organizationId, turn.conversationId)) !==
        null
      );
    }
    return (
      (await this.conversations.findChannelChat(turn.organizationId, turn.conversationId)) !== null
    );
  }
}
