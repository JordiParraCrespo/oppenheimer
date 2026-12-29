import { Injectable } from '@nestjs/common';
import type { PersistenceMapper } from '@oppenheimer/backend-ddd';
import { TelegramAccountEntity } from '../domain/telegram-account.entity';
import { TelegramAccountOrmEntity } from './telegram-account.orm-entity';

@Injectable()
export class TelegramAccountMapper
  implements PersistenceMapper<TelegramAccountEntity, TelegramAccountOrmEntity>
{
  toPersistence(entity: TelegramAccountEntity): TelegramAccountOrmEntity {
    const record = new TelegramAccountOrmEntity();
    record.id = entity.id;
    record.organizationId = entity.organizationId;
    record.userId = entity.userId;
    record.hostId = entity.hostId;
    record.label = entity.label;
    record.status = entity.status;
    record.botId = entity.botId;
    record.username = entity.username;
    record.displayName = entity.displayName;
    record.statusReason = entity.statusReason;
    record.answeringBotId = entity.answeringBotId;
    record.ownerTelegramId = entity.ownerTelegramId;
    record.ownerLinkCodeHash = entity.ownerLinkCodeHash;
    record.ownerLinkExpiresAt = entity.ownerLinkExpiresAt;
    return record;
  }

  toDomain(record: TelegramAccountOrmEntity): TelegramAccountEntity {
    return TelegramAccountEntity.create({
      id: record.id,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      props: {
        organizationId: record.organizationId,
        userId: record.userId,
        hostId: record.hostId,
        label: record.label,
        status: record.status,
        botId: record.botId,
        username: record.username,
        displayName: record.displayName,
        statusReason: record.statusReason,
        answeringBotId: record.answeringBotId,
        ownerTelegramId: record.ownerTelegramId,
        ownerLinkCodeHash: record.ownerLinkCodeHash,
        ownerLinkExpiresAt: record.ownerLinkExpiresAt,
      },
    });
  }
}
