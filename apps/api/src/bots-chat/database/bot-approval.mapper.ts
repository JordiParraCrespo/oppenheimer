import { Injectable } from '@nestjs/common';
import { storableJson, storableText } from '@oppenheimer/backend-core';
import type { PersistenceMapper } from '@oppenheimer/backend-ddd';
import {
  BOT_APPROVAL_REACHES,
  type BotApprovalReach,
  type BotApprovalStatus,
  SCOPES,
  type Scope,
} from '@oppenheimer/shared';
import { BotApprovalEntity } from '../domain/approvals/bot-approval.entity';
import { BotApprovalOrmEntity } from './bot-approval.orm-entity';

/** The stored input, narrowed once: what the column holds is what the tool validated. */
function asInput(raw: unknown): Record<string, unknown> {
  return raw && typeof raw === 'object' && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : {};
}

/** The stored reach, narrowed once; anything else reads as none. */
function asReach(raw: string | null | undefined): BotApprovalReach | null {
  return BOT_APPROVAL_REACHES.includes(raw as BotApprovalReach) ? (raw as BotApprovalReach) : null;
}

/** The stored scopes, narrowed once; an unknown one is dropped, never widened to all. */
function asScopes(raw: unknown): Scope[] | null {
  if (raw === null || raw === undefined) return null;
  return Array.isArray(raw)
    ? raw.filter((scope): scope is Scope => SCOPES.includes(scope as Scope))
    : [];
}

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
    record.reviewNote = entity.reviewNote;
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
        input: asInput(record.input),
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
        reach: asReach(record.reach),
        decidedByUserId: record.decidedByUserId,
        decidedWithScopes: asScopes(record.decidedWithScopes),
        decidedAt: record.decidedAt,
        callStartedAt: record.callStartedAt,
      },
    });
  }
}
