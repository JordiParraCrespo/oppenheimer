import { Injectable } from '@nestjs/common';
import type { Mapper } from '@oppenheimer/backend-ddd';
import { GmailConnectionOrmEntity } from './database/gmail-connection.orm-entity';
import { GmailConnectionEntity } from './domain/gmail-connection.entity';
import {
  GmailConnectionResponseDto,
  GmailWatchResponseDto,
} from './dtos/gmail-connection.response.dto';

@Injectable()
export class GmailConnectionMapper
  implements Mapper<GmailConnectionEntity, GmailConnectionOrmEntity, GmailConnectionResponseDto>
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

  /** Never the token: the account, its name, its state and how the poll last read it. */
  toResponse(entity: GmailConnectionEntity, now = new Date()): GmailConnectionResponseDto {
    const dto = new GmailConnectionResponseDto();
    dto.id = entity.id;
    dto.accountEmail = entity.accountEmail;
    dto.label = entity.label;
    dto.status = entity.status;
    dto.disconnectedAt = entity.disconnectedAt?.toISOString() ?? null;
    dto.connectedAt = entity.createdAt.toISOString();
    const check = entity.watchCheck;
    dto.watch = Object.assign(new GmailWatchResponseDto(), {
      state: entity.watchStateAt(now),
      checkedAt: check?.checkedAt?.toISOString() ?? null,
      failedAt: check?.failedAt?.toISOString() ?? null,
      failure: check?.failure ?? null,
      historyResetAt: check?.historyResetAt?.toISOString() ?? null,
    });
    return dto;
  }
}
