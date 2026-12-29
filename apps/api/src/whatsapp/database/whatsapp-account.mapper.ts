import { Injectable } from '@nestjs/common';
import type { PersistenceMapper } from '@oppenheimer/backend-ddd';
import { WhatsappAccountEntity } from '../domain/whatsapp-account.entity';
import { WhatsappAccountOrmEntity } from './whatsapp-account.orm-entity';

@Injectable()
export class WhatsappAccountMapper
  implements PersistenceMapper<WhatsappAccountEntity, WhatsappAccountOrmEntity>
{
  toPersistence(entity: WhatsappAccountEntity): WhatsappAccountOrmEntity {
    const record = new WhatsappAccountOrmEntity();
    record.id = entity.id;
    record.organizationId = entity.organizationId;
    record.userId = entity.userId;
    record.hostId = entity.hostId;
    record.label = entity.label;
    record.status = entity.status;
    record.phone = entity.phone;
    record.displayName = entity.displayName;
    record.qr = entity.qr;
    record.qrExpiresAt = entity.qrExpiresAt;
    record.statusReason = entity.statusReason;
    record.disconnectedAt = entity.disconnectedAt;
    record.answeringBotId = entity.answeringBotId;
    record.ownerPhone = entity.ownerPhone;
    record.ownerPendingPhone = entity.ownerPendingPhone;
    record.ownerCodeHash = entity.ownerCodeHash;
    record.ownerCodeExpiresAt = entity.ownerCodeExpiresAt;
    record.ownerCodeAttempts = entity.ownerCodeAttempts;
    record.ownerConfirmedAt = entity.ownerConfirmedAt;
    record.ownerMovedAt = entity.ownerMovedAt;
    record.ownerMovedToldAt = entity.ownerMovedToldAt;
    return record;
  }

  toDomain(record: WhatsappAccountOrmEntity): WhatsappAccountEntity {
    return WhatsappAccountEntity.create({
      id: record.id,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      props: {
        organizationId: record.organizationId,
        userId: record.userId,
        hostId: record.hostId,
        label: record.label,
        status: record.status,
        phone: record.phone,
        displayName: record.displayName,
        qr: record.qr,
        qrExpiresAt: record.qrExpiresAt,
        statusReason: record.statusReason,
        disconnectedAt: record.disconnectedAt,
        answeringBotId: record.answeringBotId,
        ownerPhone: record.ownerPhone,
        ownerPendingPhone: record.ownerPendingPhone,
        ownerCodeHash: record.ownerCodeHash,
        ownerCodeExpiresAt: record.ownerCodeExpiresAt,
        ownerCodeAttempts: record.ownerCodeAttempts,
        ownerConfirmedAt: record.ownerConfirmedAt,
        ownerMovedAt: record.ownerMovedAt,
        ownerMovedToldAt: record.ownerMovedToldAt,
      },
    });
  }
}
