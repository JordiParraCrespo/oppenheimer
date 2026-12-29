import { Injectable } from '@nestjs/common';
import { storableText } from '@oppenheimer/backend-core';
import type {
  WhatsappChatPlace,
  WhatsappMessage,
  WhatsappMessageDraft,
  WhatsappStoredMessage,
} from '../domain/whatsapp-message.types';
import type { WhatsappMessageOrmEntity } from './whatsapp-message.orm-entity';

/** A number's messages between the table and the bots' reads. */
@Injectable()
export class WhatsappMessageMapper {
  toPersistence(
    draft: WhatsappMessageDraft,
  ): Omit<WhatsappMessageOrmEntity, 'id' | 'createdAt' | 'seq'> {
    // Mentions and the quoted sender are read at intake, never stored.
    const { mentions: _mentions, quotedSenderId: _quotedSenderId, ...row } = draft;
    return row;
  }

  /** A voice note's transcript as its column takes it: what Postgres cannot store (NUL) removed. */
  transcriptToPersistence(transcript: string): string {
    return storableText(transcript);
  }

  /** A row intake just stored, from the draft it wrote and what the insert returned. */
  toStored(
    draft: WhatsappMessageDraft,
    row: { id: string; seq: string },
    place: WhatsappChatPlace | null,
  ): WhatsappStoredMessage {
    return { ...draft, id: row.id, seq: String(row.seq), place };
  }

  toDomain(record: WhatsappMessageOrmEntity): WhatsappMessage {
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
      fromMe: record.fromMe,
      text: record.text,
      media: record.media,
      quotedId: record.quotedId,
      sentAt: record.sentAt,
      sentByBotId: record.sentByBotId,
      voiceSeconds: record.voiceSeconds,
      transcript: record.transcript,
    };
  }
}
