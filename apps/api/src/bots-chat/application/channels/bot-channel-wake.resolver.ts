import { Inject, Injectable } from '@nestjs/common';
import { Clock } from '@oppenheimer/backend-core';
import { botDefaultModel, type UserId } from '@oppenheimer/shared';
import { BOT_CONVERSATION_REPOSITORY, BOT_TURN_REPOSITORY } from '../../bots-chat.di-tokens';
import type {
  BotChannelChat,
  BotConversationRepositoryPort,
} from '../../database/bot-conversation.repository.port';
import type { BotTurnRepositoryPort } from '../../database/bot-turn.repository.port';
import type {
  BotChannelCommand,
  ChannelTurnProps,
} from '../../domain/channels/bot-channel-turn.policy';
import type { BotMessageEntity } from '../../domain/messages/bot-message.entity';
import type { BotTurnEntity } from '../../domain/turns/bot-turn.entity';
import { BotModelAccessResolver } from '../turns/bot-model-access.resolver';

/** One message on a channel, the owner's or a contact's, for the bot that answers the chat. */
export interface BotChannelWake {
  chat: BotChannelChat;
  /** The chat's last start at or before the message, '0' for none, fixed when it was stored. */
  startsAt: string;
  /** The message's place in the chat's order (Telegram's id, `whatsapp_message.seq`). */
  messageId: string;
  command: BotChannelCommand;
  /** The owner who wrote it, or whose number a contact wrote to: only a bot they made answers. */
  userId: UserId;
  /**
   * The turn the message queues, and its opening, in the conversation that
   * holds it; made only once the bot is known to answer, so what it fetches
   * (a Slack message's images) is fetched for a bot that will read it.
   */
  turn: (
    props: ChannelTurnProps,
    conversationId: string,
  ) =>
    | { turn: BotTurnEntity; opening: BotMessageEntity }
    | Promise<{ turn: BotTurnEntity; opening: BotMessageEntity }>;
  correlationId: string | null;
  /**
   * The most turns the chat's conversation is sent in an hour; past it the
   * message is kept and wakes no one. A contact's chat has one, the owner's
   * own none.
   */
  turnsPerHour?: number;
}

/**
 * What the owner's message on a channel does to the chat's conversation with
 * its bot, the same on every channel: it lands in the conversation that holds
 * it (made now when it starts there); `/new` is only that start; `/stop` asks
 * the conversation's running turn to stop; anything else is a turn, keyed by
 * the message so a delivery twice is one turn. A bot that is gone, or that the
 * owner did not make, is woken by nothing, so a channel never reaches someone
 * else's bot. The chat, and the turn's key and words, are the channel's.
 */
@Injectable()
export class BotChannelWakeResolver {
  constructor(
    @Inject(BOT_CONVERSATION_REPOSITORY)
    private readonly conversations: BotConversationRepositoryPort,
    @Inject(BOT_TURN_REPOSITORY) private readonly turns: BotTurnRepositoryPort,
    private readonly access: BotModelAccessResolver,
    private readonly clock: Clock,
  ) {}

  async wake(wake: BotChannelWake): Promise<void> {
    const { organizationId, botId } = wake.chat;
    const bot = await this.access.findBot(organizationId, botId);
    if (!bot || bot.createdByUserId !== wake.userId) return;
    const conversationId = await this.conversations.conversationAt(
      wake.chat,
      wake.startsAt,
      wake.messageId,
    );
    // `/new` is the start of its own conversation, made above.
    if (wake.command === 'new') return;
    if (wake.command === 'stop') {
      const running = await this.turns.findRunningIn(wake.chat.organizationId, conversationId);
      if (running.isSome()) {
        await this.turns.requestCancel(running.unwrap(), this.clock.now().toDate());
      }
      return;
    }
    const props: ChannelTurnProps = {
      organizationId,
      botId: bot.id,
      requestedByUserId: wake.userId,
      provider: bot.provider,
      model: bot.model ?? botDefaultModel(bot.provider).id,
      effort: bot.effort,
    };
    const { turn, opening } = await wake.turn(props, conversationId);
    // Not on the bot's stream, which is its console chat's.
    await this.turns.enqueueOnce(turn, opening, wake.correlationId, null, wake.turnsPerHour);
  }
}
