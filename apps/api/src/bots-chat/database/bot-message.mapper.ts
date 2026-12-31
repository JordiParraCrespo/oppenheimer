import { Injectable } from '@nestjs/common';
import { storableJson, storableText } from '@oppenheimer/backend-core';
import type { PersistenceMapper } from '@oppenheimer/backend-ddd';
import type { BotMessageRole } from '@oppenheimer/shared';
import type { ChannelTurnLine } from '../domain/channels/bot-channel-turn.policy';
import type { SummarizableMessage } from '../domain/memory/bot-summary.policy';
import { BotMessageEntity, type BotToolStep } from '../domain/messages/bot-message.entity';
import { toMessageEvent } from '../domain/messages/bot-message-event.policy';
import { toAttachment, toPendingMedia } from '../domain/messages/bot-message-media.policy';
import { toToolStep } from '../domain/messages/bot-message-step.policy';
import { ENDED_TURN_STATUSES } from '../domain/turns/bot-turn.entity';
import { BotMessageOrmEntity } from './bot-message.orm-entity';

/** A step's limit as the column holds it: the time as ISO. */
function rateLimitRecordOf(step: BotToolStep): { system: string; resetAt: string } | null {
  return step.rateLimit
    ? { system: step.rateLimit.system, resetAt: step.rateLimit.resetAt.toISOString() }
    : null;
}

@Injectable()
export class BotMessageMapper implements PersistenceMapper<BotMessageEntity, BotMessageOrmEntity> {
  toPersistence(entity: BotMessageEntity): BotMessageOrmEntity {
    const record = new BotMessageOrmEntity();
    record.id = entity.id;
    record.organizationId = entity.organizationId;
    record.botId = entity.botId;
    record.conversationId = entity.conversationId;
    record.turnId = entity.turnId;
    record.role = entity.role;
    // Postgres refuses a NUL or a lone surrogate in either column (#728).
    record.content = storableText(entity.content);
    record.steps = storableJson(entity.steps).map((step) => ({
      callId: step.callId,
      name: step.name,
      input: step.input,
      output: step.output,
      isError: step.isError,
      sessionId: step.sessionId,
      subagents: step.subagents,
      allowedBy: step.allowedBy,
      mailDraft: step.mailDraft,
      visual: step.visual,
      rateLimit: rateLimitRecordOf(step),
      outcome: step.outcome,
    }));
    record.position = entity.position;
    record.event = entity.event ? { ...entity.event } : null;
    record.attachments = entity.attachments.map((attachment) => ({ ...attachment }));
    record.pendingMedia = entity.pendingMedia
      ? {
          kind: entity.pendingMedia.kind,
          ...(entity.pendingMedia.quote && { quote: storableText(entity.pendingMedia.quote) }),
        }
      : null;
    record.reaction = entity.reaction;
    record.botReaction = entity.botReaction;
    return record;
  }

  toDomain(record: BotMessageOrmEntity): BotMessageEntity {
    return BotMessageEntity.create({
      id: record.id,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      props: {
        organizationId: record.organizationId,
        botId: record.botId,
        conversationId: record.conversationId,
        turnId: record.turnId,
        role: record.role as BotMessageRole,
        content: record.content,
        steps: (record.steps ?? []).map(toToolStep),
        position: record.position,
        event: toMessageEvent(record.event),
        attachments: (record.attachments ?? []).flatMap(toAttachment),
        pendingMedia: toPendingMedia(record.pendingMedia),
        reaction: record.reaction ?? null,
        botReaction: record.botReaction ?? null,
      },
    });
  }

  /**
   * A stored message as the summary weighs it, with whether its turn (in
   * `turnStatus`) has ended; a line outside any turn has none to wait for.
   */
  toSummarizable(record: BotMessageOrmEntity, turnStatus: unknown): SummarizableMessage {
    const message = this.toDomain(record);
    return {
      id: message.id,
      role: message.role,
      content: message.content,
      steps: message.steps,
      createdAt: message.createdAt,
      turnEnded:
        message.turnId === null || ENDED_TURN_STATUSES.some((status) => status === turnStatus),
    };
  }

  /** A stored text or activity line, as a channel turn's end reads it (`unsentTexts`). */
  toChannelTurnLine(record: Pick<BotMessageOrmEntity, 'role' | 'content'>): ChannelTurnLine {
    return { role: record.role === 'activity' ? 'activity' : 'assistant', content: record.content };
  }
}
