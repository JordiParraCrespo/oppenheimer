import { Injectable } from '@nestjs/common';
import { storableJson, storableText } from '@oppenheimer/backend-core';
import type { PersistenceMapper } from '@oppenheimer/backend-ddd';
import { BOT_APPROVAL_REACHES, type BotApprovalStatus, knownScopes } from '@oppenheimer/shared';
import { oneOf, recordOf } from '@oppenheimer/shared/json';
import { BotApprovalEntity } from '../domain/approvals/bot-approval.entity';
import { causeOfRecord } from '../domain/messages/bot-step-cause.policy';
import { BotApprovalOrmEntity } from './bot-approval.orm-entity';

@Injectable()
export class BotApprovalMapper
  implements PersistenceMapper<BotApprovalEntity, BotApprovalOrmEntity>
{
  toPersistence(entity: BotApprovalEntity): BotApprovalOrmEntity {
    const record = new BotApprovalOrmEntity();
    record.id = entity.id;
    record.organizationId = entity.organizationId;
    record.botId = entity.botId;
    record.turnId = entity.turnId;
    record.tool = entity.tool;
    record.input = storableJson(entity.input);
    record.summary = entity.summary;
    record.status = entity.status;
    record.result = entity.result === null ? null : storableText(entity.result);
    record.sessionId = entity.sessionId;
    record.note = entity.note;
    record.subjectKind = entity.subject?.kind ?? null;
    record.subjectKey = entity.subject?.key ?? null;
    record.subjectLabel = entity.subject?.label ?? null;
    record.sharesOutside = entity.sharesOutside;
    record.perCallOnly = entity.perCallOnly;
    record.reviewNote = entity.reviewNote === null ? null : storableText(entity.reviewNote);
    record.reviewCause = entity.reviewCause && storableJson(entity.reviewCause);
    record.reach = entity.reach;
    record.decidedByUserId = entity.decidedByUserId;
    record.decidedWithScopes = entity.decidedWithScopes ? [...entity.decidedWithScopes] : null;
    record.decidedAt = entity.decidedAt;
    record.callStartedAt = entity.callStartedAt;
    return record;
  }

  toDomain(record: BotApprovalOrmEntity): BotApprovalEntity {
    return BotApprovalEntity.create({
      id: record.id,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      props: {
        organizationId: record.organizationId,
        botId: record.botId,
        turnId: record.turnId,
        tool: record.tool,
        input: recordOf(record.input),
        summary: record.summary,
        status: record.status as BotApprovalStatus,
        result: record.result,
        sessionId: record.sessionId,
        note: record.note,
        subject:
          record.subjectKind && record.subjectKey && record.subjectLabel
            ? { kind: record.subjectKind, key: record.subjectKey, label: record.subjectLabel }
            : null,
        sharesOutside: record.sharesOutside ?? false,
        perCallOnly: record.perCallOnly ?? false,
        reviewNote: record.reviewNote ?? null,
        reviewCause: causeOfRecord(record.reviewCause),
        reach: oneOf(BOT_APPROVAL_REACHES, record.reach),
        decidedByUserId: record.decidedByUserId,
        decidedWithScopes: record.decidedWithScopes ? knownScopes(record.decidedWithScopes) : null,
        decidedAt: record.decidedAt,
        callStartedAt: record.callStartedAt,
      },
    });
  }
}
