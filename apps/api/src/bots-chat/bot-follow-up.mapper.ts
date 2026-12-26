import { Injectable } from '@nestjs/common';
import { storableText } from '@oppenheimer/backend-core';
import {
  BOT_FOLLOW_UP_NOTIFY,
  BOT_FOLLOW_UP_OUTCOMES,
  BOT_FOLLOW_UP_STATUSES,
  type BotFollowUpStatus,
  SCOPES,
  type Scope,
} from '@oppenheimer/shared';
import { BotFollowUpOrmEntity } from './database/bot-follow-up.orm-entity';
import type { BotFollowUpPage } from './database/bot-follow-up.repository.port';
import { BotFollowUpEntity } from './domain/follow-ups/bot-follow-up.entity';
import type { FollowUpJob } from './domain/follow-ups/bot-follow-up.policy';
import { botFollowUpListCursor } from './domain/messages/bot-list-cursor.policy';
import { promptText } from './domain/tools/bot-prompt-text.policy';
import { formatToolTime } from './domain/tools/bot-tool-text.policy';
import {
  type BotFollowUpPageResponseDto,
  BotFollowUpResponseDto,
} from './dtos/bot-follow-up.response.dto';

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

  toResponse(entity: BotFollowUpEntity): BotFollowUpResponseDto {
    const dto = new BotFollowUpResponseDto();
    dto.id = entity.id;
    dto.target = entity.target;
    dto.condition = entity.condition;
    dto.notify = entity.notify;
    dto.status = entity.status;
    dto.looks = entity.looks;
    dto.nextCheckAt = entity.nextCheckAt?.toISOString() ?? null;
    dto.deadlineAt = entity.deadlineAt.toISOString();
    dto.lastCheckedAt = entity.lastCheckedAt?.toISOString() ?? null;
    dto.lastOutcome = entity.lastOutcome;
    dto.lastVerifiedState = entity.lastVerifiedState;
    dto.lastVerifiedAt = entity.lastVerifiedAt?.toISOString() ?? null;
    dto.evidence = entity.evidence;
    dto.createdAt = entity.createdAt.toISOString();
    dto.endedAt = entity.endedAt?.toISOString() ?? null;
    return dto;
  }

  /** A page of the walk, its cursor issued for the status it was read in. */
  toPageResponse(
    page: BotFollowUpPage,
    status: BotFollowUpStatus | undefined,
    limit: number,
  ): BotFollowUpPageResponseDto {
    return {
      data: page.items.map((followUp) => this.toResponse(followUp)),
      meta: {
        limit,
        nextCursor: page.next ? botFollowUpListCursor.encode(status, page.next) : null,
        total: page.total,
      },
    };
  }

  /** What a follow-up last verified, as a tool or a check is told it. */
  static lastVerifiedText(followUp: BotFollowUpEntity, timeZone: string): string {
    const { lastVerifiedState: state, lastVerifiedAt: at } = followUp;
    return state && at
      ? promptText('core/wake-check-back.last-verified', {
          state,
          at: formatToolTime(at, timeZone),
        })
      : promptText('core/wake-check-back.none-verified');
  }

  /** One follow-up as a line of `list_follow_ups`, times in the turn's zone. */
  static toToolLine(followUp: BotFollowUpEntity, timeZone: string): string {
    const time = (at: Date) => formatToolTime(at, timeZone);
    const when = followUp.active
      ? promptText('core/tools-check-back.list-follow-ups-next', {
          next: followUp.nextCheckAt ? time(followUp.nextCheckAt) : '-',
          deadline: time(followUp.deadlineAt),
        })
      : promptText('core/tools-check-back.list-follow-ups-ended', {
          endedAt: followUp.endedAt ? time(followUp.endedAt) : '-',
        });
    const line = promptText('core/tools-check-back.list-follow-ups-item', {
      followUpId: followUp.id,
      status: followUp.status,
      target: followUp.target,
      condition: followUp.condition ?? promptText('core/wake-check-back.no-condition'),
      lastVerified: BotFollowUpMapper.lastVerifiedText(followUp, timeZone),
      when,
    });
    return followUp.evidence
      ? `${line} ${promptText('core/tools-check-back.list-follow-ups-evidence', { evidence: followUp.evidence })}`
      : line;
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

function oneOf<T extends string>(values: readonly T[], value: string | null): T | null {
  return values.find((candidate) => candidate === value) ?? null;
}

function scopesOf(stored: readonly string[]): Scope[] {
  return stored.filter((scope): scope is Scope => (SCOPES as readonly string[]).includes(scope));
}
