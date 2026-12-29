import { Injectable } from '@nestjs/common';
import type { PersistenceMapper } from '@oppenheimer/backend-ddd';
import type { BotImageMimeType } from '@oppenheimer/shared';
import { BotAttachmentEntity } from '../domain/messages/bot-attachment.entity';
import { BotAttachmentOrmEntity } from './bot-attachment.orm-entity';

@Injectable()
export class BotAttachmentMapper
  implements PersistenceMapper<BotAttachmentEntity, BotAttachmentOrmEntity>
{
  toPersistence(entity: BotAttachmentEntity): BotAttachmentOrmEntity {
    const record = new BotAttachmentOrmEntity();
    record.id = entity.id;
    record.organizationId = entity.organizationId;
    record.botId = entity.botId;
    record.uploadedByUserId = entity.uploadedByUserId;
    record.messageId = entity.messageId;
    record.storageKey = entity.storageKey;
    record.mimeType = entity.mimeType;
    record.sizeBytes = entity.sizeBytes;
    record.name = entity.name;
    return record;
  }

  toDomain(record: BotAttachmentOrmEntity): BotAttachmentEntity {
    return BotAttachmentEntity.create({
      id: record.id,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      props: {
        organizationId: record.organizationId,
        botId: record.botId,
        uploadedByUserId: record.uploadedByUserId,
        messageId: record.messageId,
        storageKey: record.storageKey,
        mimeType: record.mimeType as BotImageMimeType,
        sizeBytes: record.sizeBytes,
        name: record.name,
      },
    });
  }
}
