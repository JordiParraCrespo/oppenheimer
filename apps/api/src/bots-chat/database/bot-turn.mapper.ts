import { Injectable } from '@nestjs/common';
import { storableText } from '@oppenheimer/backend-core';
import type { PersistenceMapper } from '@oppenheimer/backend-ddd';
import { type BotProvider, type BotTurnStatus, knownScopes } from '@oppenheimer/shared';
import type { SessionEffort } from '@oppenheimer/shared/agents';
import { oneOf } from '@oppenheimer/shared/json';
import {
  BOT_CONTACT_CHATS,
  BotTurnEntity,
  type BotTurnPlanLimits,
  type BotTurnPlanWindow,
} from '../domain/turns/bot-turn.entity';
import { turnLaneOf, turnOriginOf } from '../domain/turns/bot-turn-origin.policy';
import { BotTurnOrmEntity, type BotTurnPlanLimitsRecord } from './bot-turn.orm-entity';

/** The windows as `"planLimits"` stores them: resets as ISO 8601. */
function planLimitsToRecord(limits: BotTurnPlanLimits | null): BotTurnPlanLimitsRecord | null {
  if (!limits) return null;
  const window = (w: BotTurnPlanWindow | null) =>
    w ? { usedPercent: w.usedPercent, resetsAt: w.resetsAt?.toISOString() ?? null } : null;
  return { fiveHour: window(limits.fiveHour), sevenDay: window(limits.sevenDay) };
}

/** `"planLimits"` read back, loosely: a window that does not read as one is left out. */
function planLimitsFromRecord(value: unknown): BotTurnPlanLimits | null {
  if (typeof value !== 'object' || value === null) return null;
  const record = value as Record<string, unknown>;
  const window = (raw: unknown): BotTurnPlanWindow | null => {
    if (typeof raw !== 'object' || raw === null) return null;
    const { usedPercent, resetsAt } = raw as Record<string, unknown>;
    if (typeof usedPercent !== 'number' || !Number.isFinite(usedPercent)) return null;
    const reset = typeof resetsAt === 'string' ? new Date(resetsAt) : null;
    return {
      usedPercent,
      resetsAt: reset && !Number.isNaN(reset.getTime()) ? reset : null,
    };
  };
  const limits = { fiveHour: window(record.fiveHour), sevenDay: window(record.sevenDay) };
  return limits.fiveHour || limits.sevenDay ? limits : null;
}

@Injectable()
export class BotTurnMapper implements PersistenceMapper<BotTurnEntity, BotTurnOrmEntity> {
  toPersistence(entity: BotTurnEntity): BotTurnOrmEntity {
    const record = new BotTurnOrmEntity();
    record.id = entity.id;
    record.organizationId = entity.organizationId;
    record.botId = entity.botId;
    record.conversationId = entity.conversationId;
    record.requestedByUserId = entity.requestedByUserId;
    record.status = entity.status;
    record.origin = entity.origin;
    record.sourceKey = entity.sourceKey;
    record.provider = entity.provider;
    record.model = entity.model;
    record.effort = entity.effort;
    record.timeZone = entity.timeZone;
    record.credentialScopes = entity.credentialScopes ? [...entity.credentialScopes] : null;
    record.lane = entity.lane;
    record.chainId = entity.chainId;
    record.chainDepth = entity.chainDepth;
    record.askedByBotId = entity.askedByBotId;
    record.askedByTurnId = entity.askedByTurnId;
    record.replyRequested = entity.replyRequested;
    record.steer = entity.steer;
    record.contact = entity.contact;
    record.answersTurnId = entity.answersTurnId;
    record.error = entity.error === null ? null : storableText(entity.error);
    record.failure = entity.failure;
    record.inputTokens = entity.inputTokens;
    record.outputTokens = entity.outputTokens;
    record.cacheReadTokens = entity.cacheReadTokens;
    record.cacheWriteTokens = entity.cacheWriteTokens;
    record.contextTokens = entity.context?.tokens ?? null;
    record.contextWindow = entity.context?.window ?? null;
    record.planLimits = planLimitsToRecord(entity.planLimits);
    record.cancelRequestedAt = entity.cancelRequestedAt;
    record.startedAt = entity.startedAt;
    record.endedAt = entity.endedAt;
    return record;
  }

  toDomain(record: BotTurnOrmEntity): BotTurnEntity {
    return BotTurnEntity.create({
      id: record.id,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      props: {
        organizationId: record.organizationId,
        botId: record.botId,
        conversationId: record.conversationId,
        requestedByUserId: record.requestedByUserId ?? null,
        status: record.status as BotTurnStatus,
        origin: turnOriginOf(record.origin),
        sourceKey: record.sourceKey ?? null,
        provider: record.provider as BotProvider,
        model: record.model,
        effort: (record.effort ?? null) as SessionEffort | null,
        timeZone: record.timeZone ?? null,
        credentialScopes: record.credentialScopes ? knownScopes(record.credentialScopes) : null,
        lane: turnLaneOf(record.lane),
        chainId: record.chainId ?? null,
        chainDepth: record.chainDepth ?? 0,
        askedByBotId: record.askedByBotId ?? null,
        askedByTurnId: record.askedByTurnId ?? null,
        replyRequested: record.replyRequested === true,
        steer: record.steer === true,
        contact: oneOf(BOT_CONTACT_CHATS, record.contact),
        answersTurnId: record.answersTurnId ?? null,
        heldForTurnId: record.heldForTurnId ?? null,
        error: record.error ?? null,
        failure: record.failure ?? null,
        inputTokens: record.inputTokens,
        outputTokens: record.outputTokens,
        cacheReadTokens: record.cacheReadTokens,
        cacheWriteTokens: record.cacheWriteTokens,
        context:
          record.contextTokens === null || record.contextTokens === undefined
            ? null
            : { tokens: record.contextTokens, window: record.contextWindow ?? null },
        planLimits: planLimitsFromRecord(record.planLimits),
        cancelRequestedAt: record.cancelRequestedAt ?? null,
        startedAt: record.startedAt ?? null,
        endedAt: record.endedAt ?? null,
      },
    });
  }
}
