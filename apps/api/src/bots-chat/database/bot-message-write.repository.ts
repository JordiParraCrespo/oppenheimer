import { Inject, Injectable } from '@nestjs/common';
import type { BotId, OrganizationId } from '@oppenheimer/shared';
import type { EntityManager } from 'typeorm';
import { BOT_CHAT_STATE_REPOSITORY } from '../../bots/bots.di-tokens';
import type { BotChatStateRepositoryPort } from '../../bots/database/bot-chat-state.repository.port';
import type { BotMessageEntity } from '../domain/messages/bot-message.entity';
import { BotMessageMapper } from './bot-message.mapper';
import type { BotMessageOrmEntity } from './bot-message.orm-entity';

/** What a message is written as, by every writer of `bot_message`, in this order. */
export const MESSAGE_COLUMNS = `id, "organizationId", "botId", "turnId", "role", "content", "steps", "position", "event", "attachments", "conversationId", "pendingMedia"`;
export const MESSAGE_VALUES =
  '$1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9::jsonb, $10::jsonb, $11, $12::jsonb';

export function messageParameters(record: BotMessageOrmEntity): unknown[] {
  return [
    record.id,
    record.organizationId,
    record.botId,
    record.turnId,
    record.role,
    record.content,
    JSON.stringify(record.steps),
    record.position,
    record.event ? JSON.stringify(record.event) : null,
    JSON.stringify(record.attachments),
    record.conversationId,
    record.pendingMedia ? JSON.stringify(record.pendingMedia) : null,
  ];
}

/** The one way a new message is stored, in the transaction of whatever owes it (a turn, a goal, a card). */
@Injectable()
export class BotMessageWriteRepository {
  constructor(
    private readonly mapper: BotMessageMapper,
    @Inject(BOT_CHAT_STATE_REPOSITORY) private readonly chatState: BotChatStateRepositoryPort,
  ) {}

  /**
   * A message, and when it is yours or the bot's text, the bot's last message
   * for the sidebar; in the caller's transaction.
   */
  async insertWithin(manager: EntityManager, message: BotMessageEntity): Promise<void> {
    const record = this.mapper.toPersistence(message);
    // A turn's line needs no look: its turn already references the conversation.
    if (message.turnId === null) await ensureConsoleWithin(manager, message);
    await manager.query(
      `INSERT INTO bot_message (${MESSAGE_COLUMNS}) VALUES (${MESSAGE_VALUES})`,
      messageParameters(record),
    );
    const { role } = message;
    // The sidebar's line is a conversation's words: an activity line, an event
    // or the images a bot showed are none, and leave the bot's last words there.
    if (role === 'activity' || role === 'event') return;
    if (role === 'assistant' && !message.content) return;
    await this.chatState.recordWordsWithin(manager, message, { role, content: record.content });
  }
}

/**
 * The bot's console chat as a `bot_conversation` row, made the first time
 * anything is written to it (the migration made it for every bot that
 * existed); a bot deleted since gets none. Nothing for a channel's
 * conversation, which is made before its first turn.
 */
export async function ensureConsoleWithin(
  manager: EntityManager,
  owner: { organizationId: OrganizationId; botId: BotId; conversationId: string },
): Promise<void> {
  if (owner.conversationId !== owner.botId) return;
  // PK_bot_conversation.
  await manager.query(
    `INSERT INTO bot_conversation (id, "organizationId", "botId", kind)
     SELECT $2, $1, $2, 'console'
      WHERE EXISTS (SELECT 1 FROM bot WHERE "organizationId" = $1 AND id = $2)
     ON CONFLICT (id) DO NOTHING`,
    [owner.organizationId, owner.botId],
  );
}
