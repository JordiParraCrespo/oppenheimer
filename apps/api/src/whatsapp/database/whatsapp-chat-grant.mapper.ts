import { Injectable } from '@nestjs/common';
import type { PersistenceMapper } from '@oppenheimer/backend-ddd';
import { WhatsappChatGrantEntity } from '../domain/whatsapp-chat-grant.entity';
import { WhatsappChatGrantOrmEntity } from './whatsapp-chat-grant.orm-entity';

@Injectable()
export class WhatsappChatGrantMapper
  implements PersistenceMapper<WhatsappChatGrantEntity, WhatsappChatGrantOrmEntity>
{
  toPersistence(entity: WhatsappChatGrantEntity): WhatsappChatGrantOrmEntity {
    const record = new WhatsappChatGrantOrmEntity();
    record.id = entity.id;
    record.organizationId = entity.organizationId;
    record.accountId = entity.accountId;
    record.chatId = entity.chatId;
    record.chatKind = entity.chatKind;
    record.chatName = entity.chatName;
    record.botId = entity.botId;
    record.grantedByBotId = entity.grantedByBotId;
    record.stoppedAt = entity.stoppedAt;
    return record;
  }

  toDomain(record: WhatsappChatGrantOrmEntity): WhatsappChatGrantEntity {
    return WhatsappChatGrantEntity.create({
      id: record.id,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      props: {
        organizationId: record.organizationId,
        accountId: record.accountId,
        chatId: record.chatId,
        chatKind: record.chatKind,
        chatName: record.chatName,
        botId: record.botId,
        grantedByBotId: record.grantedByBotId,
        stoppedAt: record.stoppedAt,
      },
    });
  }
}
