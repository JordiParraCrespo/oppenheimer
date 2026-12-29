import { Injectable } from '@nestjs/common';
import { storableText } from '@oppenheimer/backend-core';
import {
  BOT_FOLLOW_UP_NOTIFY,
  BOT_FOLLOW_UP_OUTCOMES,
  BOT_FOLLOW_UP_STATUSES,
  SCOPES,
  type Scope,
} from '@oppenheimer/shared';
import { BotFollowUpEntity } from '../domain/follow-ups/bot-follow-up.entity';
import type { FollowUpJob } from '../domain/follow-ups/bot-follow-up.policy';
import { BotFollowUpOrmEntity } from './bot-follow-up.orm-entity';

function oneOf<T extends string>(values: readonly T[], value: string | null): T | null {
  return values.find((candidate) => candidate === value) ?? null;
}

function scopesOf(stored: readonly string[]): Scope[] {
  return stored.filter((scope): scope is Scope => (SCOPES as readonly string[]).includes(scope));
}

@Injectable()
export class BotFollowUpMapper {
  toPersistence(entity: BotFollowUpEntity): BotFollowUpOrmEntity {
    const record = new BotFollowUpOrmEntity();
    record.id = entity.id;
    record.organizationId = entity.organizationId;
    record.botId = entity.botId;
    record.originTurnId = entity.originTurnId;
    record.conversationId = entity.conversationId;
    // Postgres refuses NUL in text: what the model wrote is made storable.
    record.target = storableText(entity.target);
    record.condition = entity.condition === null ? null : storableText(entity.condition);
    record.conditionKey = entity.conditionKey;
    record.notify = entity.notify;
    record.status = entity.status;
    record.looks = entity.looks;
    record.nextCheckAt = entity.nextCheckAt;
    record.deadlineAt = entity.deadlineAt;
    record.lastCheckedAt = entity.lastCheckedAt;
    record.lastOutcome = entity.lastOutcome;
    record.lastVerifiedState =
      entity.lastVerifiedState === null ? null : storableText(entity.lastVerifiedState);
    record.lastVerifiedAt = entity.lastVerifiedAt;
    record.evidence = entity.evidence === null ? null : storableText(entity.evidence);
    record.credentialScopes = entity.credentialScopes ? [...entity.credentialScopes] : null;
    record.timeZone = entity.timeZone;
    record.endedAt = entity.endedAt;
    record.createdAt = entity.createdAt;
    record.version = entity.version;
    return record;
  }

  toDomain(record: BotFollowUpOrmEntity): BotFollowUpEntity {
    return BotFollowUpEntity.create({
      id: record.id,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      version: record.version,
      props: {
        organizationId: record.organizationId,
        botId: record.botId,
        originTurnId: record.originTurnId,
        conversationId: record.conversationId,
        target: record.target,
        condition: record.condition,
        conditionKey: record.conditionKey,
        notify: oneOf(BOT_FOLLOW_UP_NOTIFY, record.notify) ?? 'changes',
        status: oneOf(BOT_FOLLOW_UP_STATUSES, record.status) ?? 'cancelled',
        looks: record.looks,
        nextCheckAt: record.nextCheckAt,
        deadlineAt: record.deadlineAt,
        lastCheckedAt: record.lastCheckedAt,
        lastOutcome: oneOf(BOT_FOLLOW_UP_OUTCOMES, record.lastOutcome),
        lastVerifiedState: record.lastVerifiedState,
        lastVerifiedAt: record.lastVerifiedAt,
        evidence: record.evidence,
        credentialScopes: record.credentialScopes ? scopesOf(record.credentialScopes) : null,
        timeZone: record.timeZone,
        endedAt: record.endedAt,
      },
    });
  }

  /** A follow-up's job as its payload carries it, the time as ISO 8601. */
  toJobPayload(job: FollowUpJob): Record<string, unknown> {
    return {
      followUpId: job.followUpId,
      organizationId: job.organizationId,
      step: job.step,
      kind: job.kind,
      at: job.at.toISOString(),
    };
  }

  /** A job's payload read back as a follow-up's job; null for one that is not (a look staged before follow-ups were rows). */
  toJob(input: unknown): FollowUpJob | null {
    const data =
      typeof input === 'object' && input !== null ? (input as Record<string, unknown>) : {};
    const { followUpId, organizationId, step, kind } = data;
    const at = new Date(typeof data.at === 'string' ? data.at : Number.NaN);
    if (typeof followUpId !== 'string' || typeof organizationId !== 'string') return null;
    if (typeof step !== 'number' || !Number.isInteger(step) || step < 0) return null;
    if (kind !== 'look' && kind !== 'expire') return null;
    if (Number.isNaN(at.getTime())) return null;
    return { followUpId, organizationId, step, kind, at };
  }
}
