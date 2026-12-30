import { Injectable } from '@nestjs/common';
import type { PersistenceMapper } from '@oppenheimer/backend-ddd';
import { GmailConnectionEntity } from '../domain/gmail-connection.entity';
import { GmailConnectionOrmEntity } from './gmail-connection.orm-entity';

@Injectable()
export class GmailConnectionMapper
  implements PersistenceMapper<GmailConnectionEntity, GmailConnectionOrmEntity>
{
  toPersistence(entity: GmailConnectionEntity): GmailConnectionOrmEntity {
    const record = new GmailConnectionOrmEntity();
    record.id = entity.id;
    record.organizationId = entity.organizationId;
    record.userId = entity.userId;
    record.googleSubject = entity.googleSubject;
    record.accountEmail = entity.accountEmail;
    record.label = entity.label;
    record.refreshTokenSealed = entity.refreshTokenSealed;
    record.scopes = entity.scopes;
    record.status = entity.status;
    record.disconnectedAt = entity.disconnectedAt;
    return record;
  }

  toDomain(record: GmailConnectionOrmEntity): GmailConnectionEntity {
    return GmailConnectionEntity.create({
      id: record.id,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      props: {
        organizationId: record.organizationId,
        userId: record.userId,
        googleSubject: record.googleSubject,
        accountEmail: record.accountEmail,
        label: record.label,
        refreshTokenSealed: record.refreshTokenSealed,
        scopes: record.scopes ?? [],
        status: record.status,
        disconnectedAt: record.disconnectedAt,
        historyId: record.historyId,
        watchCheck: record.watchCheck
          ? {
              checkedAt: record.watchCheck.checkedAt,
              failedAt: record.watchCheck.failedAt,
              failure: record.watchCheck.failure,
              historyResetAt: record.watchCheck.historyResetAt,
            }
          : null,
      },
    });
  }
}
