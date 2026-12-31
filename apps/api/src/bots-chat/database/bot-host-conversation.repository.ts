import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { None, type Option, Some } from 'oxide.ts';
import type { Repository } from 'typeorm';
import { BotHostConversationOrmEntity } from './bot-host-conversation.orm-entity';
import type {
  BotHostChat,
  BotHostConversationRepositoryPort,
} from './bot-host-conversation.repository.port';

/** One row per chat and host, read by its key and written as an upsert. */
@Injectable()
export class BotHostConversationRepository implements BotHostConversationRepositoryPort {
  constructor(
    @InjectRepository(BotHostConversationOrmEntity)
    private readonly rows: Repository<BotHostConversationOrmEntity>,
  ) {}

  async find(chat: BotHostChat): Promise<Option<string>> {
    const row = await this.rows.findOneBy({
      organizationId: chat.organizationId,
      conversationId: chat.conversationId,
      hostId: chat.hostId,
    });
    // A row is the bot's: a conversation id another bot's row holds is never resumed.
    return row && row.botId === chat.botId ? Some(row.claudeConversationId) : None;
  }

  async remember(chat: BotHostChat, claudeConversationId: string): Promise<void> {
    await this.rows.query(
      `INSERT INTO bot_host_conversation
         ("organizationId", "botId", "conversationId", "hostId", "claudeConversationId")
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT ("organizationId", "conversationId", "hostId")
       DO UPDATE SET "claudeConversationId" = EXCLUDED."claudeConversationId",
                     "botId" = EXCLUDED."botId",
                     "updatedAt" = now()`,
      [chat.organizationId, chat.botId, chat.conversationId, chat.hostId, claudeConversationId],
    );
  }
}
