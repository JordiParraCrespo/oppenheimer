import { Inject, Injectable } from '@nestjs/common';
import { BOT_ACTIVE_TURN_STATUSES, type BotId, type OrganizationId } from '@oppenheimer/shared';
import { None, type Option, Some } from 'oxide.ts';
import { DataSource, type EntityManager } from 'typeorm';
import { BOT_CHAT_STATE_REPOSITORY } from '../../bots/bots.di-tokens';
import type { BotChatStateRepositoryPort } from '../../bots/database/bot-chat-state.repository.port';
import {
  type ChannelConversationStart,
  channelConversationFor,
  OFF_CHANNEL_CONVERSATION_KINDS,
} from '../domain/channels/bot-channel-turn.policy';
import { type BotConversationChatRecord, BotConversationMapper } from './bot-conversation.mapper';
import type {
  BotChannelChat,
  BotConversationRepositoryPort,
} from './bot-conversation.repository.port';

type ChatOf<K extends BotChannelChat['kind']> = Extract<BotChannelChat, { kind: K }>;

/**
 * Each channel's account, in one place: its column, which names the partial
 * unique on its chats (`UQ_bot_conversation_<kind>_chat`) that `ON CONFLICT`
 * names, and the chat's id for it. A channel is a row here.
 */
const CHANNEL_ACCOUNT: {
  [K in BotChannelChat['kind']]: { column: string; of: (chat: ChatOf<K>) => string };
} = {
  telegram: { column: '"telegramAccountId"', of: (chat) => chat.telegramAccountId },
  whatsapp: { column: '"whatsappAccountId"', of: (chat) => chat.whatsappAccountId },
  slack: { column: '"slackAccountId"', of: (chat) => chat.slackAccountId },
};

/** The chat's channel account: its column and its id. */
function accountOf<K extends BotChannelChat['kind']>(
  chat: ChatOf<K>,
): { column: string; id: string } {
  const account = CHANNEL_ACCOUNT[chat.kind as K];
  return { column: account.column, id: account.of(chat) };
}

@Injectable()
export class BotConversationRepository implements BotConversationRepositoryPort {
  constructor(
    private readonly dataSource: DataSource,
    private readonly mapper: BotConversationMapper,
    @Inject(BOT_CHAT_STATE_REPOSITORY) private readonly chatState: BotChatStateRepositoryPort,
  ) {}

  async conversationAt(chat: BotChannelChat, startsAt: string, messageId: string): Promise<string> {
    const { column: account, id: accountId } = accountOf(chat);
    const params = [chat.organizationId, accountId, chat.chatId];
    // UQ_bot_conversation_<kind>_chat's leading columns: a chat's starts are a handful.
    const [latest]: ChannelConversationStart[] = await this.dataSource.query(
      `SELECT id, "botId", "startsAtMessageId"::text AS "startsAt" FROM bot_conversation
        WHERE ${account} = $2 AND "chatId" = $3 AND "organizationId" = $1
          AND "startsAtMessageId" <= $4::bigint
        ORDER BY "startsAtMessageId" DESC, ("botId" = $5) DESC LIMIT 1`,
      [...params, messageId, chat.botId],
    );
    const decided = channelConversationFor(latest ?? null, startsAt, messageId, chat.botId);
    if ('use' in decided) return decided.use;
    const { start } = decided;
    await this.dataSource.query(
      `INSERT INTO bot_conversation ("organizationId", "botId", kind, ${account}, "chatId", "startsAtMessageId")
       VALUES ($1, $4, $6, $2, $3, $5)
       ON CONFLICT (${account}, "chatId", "botId", "startsAtMessageId")
         WHERE ${account} IS NOT NULL DO NOTHING`,
      [...params, chat.botId, start, chat.kind],
    );
    const [opened]: { id: string }[] = await this.dataSource.query(
      `SELECT id FROM bot_conversation
        WHERE ${account} = $2 AND "chatId" = $3 AND "botId" = $4
          AND "startsAtMessageId" = $5::bigint AND "organizationId" = $1`,
      [...params, chat.botId, start],
    );
    return opened.id;
  }

  async findChannelChat(
    organizationId: OrganizationId,
    conversationId: string,
  ): Promise<Option<BotChannelChat>> {
    // PK_bot_conversation.
    const [row]: BotConversationChatRecord[] = await this.dataSource.query(
      `SELECT "organizationId", "botId", kind, "telegramAccountId", "whatsappAccountId", "slackAccountId", "chatId"
         FROM bot_conversation
        WHERE "organizationId" = $1 AND id = $2 AND kind <> ALL($3)`,
      [organizationId, conversationId, OFF_CHANNEL_CONVERSATION_KINDS],
    );
    const chat = row ? this.mapper.toChannelChat(row) : null;
    return chat ? Some(chat) : None;
  }

  async deleteWithin(
    manager: EntityManager,
    organizationId: OrganizationId,
    botId: BotId,
  ): Promise<void> {
    const params = [organizationId, botId];
    // Each by its bot index (the summary by its key), children before the
    // turns the caller deletes after, so no row is left to a cascade.
    await manager.query(
      `DELETE FROM bot_conversation_summary WHERE "organizationId" = $1 AND "botId" = $2`,
      params,
    );
    await manager.query(
      `DELETE FROM bot_approval WHERE "organizationId" = $1 AND "botId" = $2`,
      params,
    );
    await manager.query(
      `DELETE FROM bot_question WHERE "organizationId" = $1 AND "botId" = $2`,
      params,
    );
    await manager.query(
      `DELETE FROM bot_form WHERE "organizationId" = $1 AND "botId" = $2`,
      params,
    );
    // Claude Code's conversations on its hosts: a cleared chat starts afresh there too.
    await manager.query(
      `DELETE FROM bot_host_conversation WHERE "organizationId" = $1 AND "botId" = $2`,
      params,
    );
    // A channel chat's conversations with no turn at work, their turns and
    // messages with them (FK_bot_turn_conversation, FK_bot_message_conversation).
    await manager.query(
      `DELETE FROM bot_conversation c
        WHERE c."organizationId" = $1 AND c."botId" = $2 AND c.kind <> ALL($3)
          AND NOT EXISTS (
            SELECT 1 FROM bot_turn t
             WHERE t."organizationId" = c."organizationId" AND t."conversationId" = c.id
               AND t.status = ANY($4))`,
      [...params, OFF_CHANNEL_CONVERSATION_KINDS, BOT_ACTIVE_TURN_STATUSES],
    );
    // The console chat's: its conversation's id is the bot's.
    await manager.query(
      `DELETE FROM bot_message WHERE "organizationId" = $1 AND "conversationId" = $2`,
      params,
    );
    await this.chatState.clearWordsWithin(manager, { organizationId, botId });
  }
}
