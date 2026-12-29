import { Injectable } from '@nestjs/common';
import type { TelegramMessage, TelegramMessageDraft } from '../domain/telegram-message.types';
import type { TelegramMessageOrmEntity } from './telegram-message.orm-entity';

/** A Telegram bot's messages between the table and the bots' reads. */
@Injectable()
export class TelegramMessageMapper {
  toPersistence(draft: TelegramMessageDraft): Omit<TelegramMessageOrmEntity, 'id' | 'createdAt'> {
    return { ...draft };
  }

  toDomain(record: TelegramMessageOrmEntity): TelegramMessage {
    return {
      id: record.id,
      accountId: record.accountId,
      organizationId: record.organizationId,
      externalId: record.externalId,
      chatId: record.chatId,
      chatKind: record.chatKind,
      chatName: record.chatName,
      senderId: record.senderId,
      senderName: record.senderName,
      senderUsername: record.senderUsername,
      fromBot: record.fromBot,
      text: record.text,
      media: record.media,
      replyToId: record.replyToId,
      sentAt: record.sentAt,
      sentByBotId: record.sentByBotId,
    };
  }
}
