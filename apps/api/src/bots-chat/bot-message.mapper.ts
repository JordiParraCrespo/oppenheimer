import { Injectable } from '@nestjs/common';
import type { BotSteer } from '@oppenheimer/backend-agents';
import { storableJson, storableText } from '@oppenheimer/backend-core';
import type { Mapper } from '@oppenheimer/backend-ddd';
import type { BotMessageEvent, BotMessageRole } from '@oppenheimer/shared';
import { BotMessageOrmEntity } from './database/bot-message.orm-entity';
import type { BotSteerTaken } from './database/bot-turn.repository.port';
import type { ChannelTurnLine } from './domain/channels/bot-channel-turn.policy';
import type { SummarizableMessage } from './domain/memory/bot-summary.policy';
import { BotMessageEntity, type BotToolStep } from './domain/messages/bot-message.entity';
import { toMessageEvent } from './domain/messages/bot-message-event.policy';
import { toAttachment, toPendingMedia } from './domain/messages/bot-message-media.policy';
import { toToolStep } from './domain/messages/bot-message-step.policy';
import { ENDED_TURN_STATUSES } from './domain/turns/bot-turn.entity';
import { BotAttachmentResponseDto } from './dtos/bot-attachment.response.dto';
import {
  BotApprovalEventResponseDto,
  BotCheckBackEventResponseDto,
  BotCompactionEventResponseDto,
  BotDreamEventResponseDto,
  BotFormEventResponseDto,
  BotGithubAskEventResponseDto,
  BotGoalEventResponseDto,
  BotJobEventResponseDto,
  BotLoopEventResponseDto,
  type BotMessageEventResponseDto,
  BotMessageResponseDto,
  BotPeerMessageEventResponseDto,
  BotPeerReplyEventResponseDto,
  BotPullRequestEventResponseDto,
  BotQuestionEventResponseDto,
  BotRoutineEventResponseDto,
  BotSessionEventResponseDto,
  BotTaskEventResponseDto,
} from './dtos/bot-message.response.dto';

@Injectable()
export class BotMessageMapper
  implements Mapper<BotMessageEntity, BotMessageOrmEntity, BotMessageResponseDto>
{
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

  toResponse(entity: BotMessageEntity): BotMessageResponseDto {
    const dto = new BotMessageResponseDto();
    dto.id = entity.id;
    dto.turnId = entity.turnId;
    dto.role = entity.role;
    dto.content = entity.content;
    dto.steps = entity.steps.map((step) => ({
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
    }));
    dto.event = entity.event ? toEventResponse(entity.event) : null;
    dto.reaction = entity.reaction;
    dto.botReaction = entity.botReaction;
    dto.attachments = entity.attachments.map((attachment) =>
      Object.assign(new BotAttachmentResponseDto(), attachment),
    );
    dto.createdAt = entity.createdAt.toISOString();
    return dto;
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

  /**
   * A steer a running turn took, as its engine hands it to the model: its
   * words, under the stored message's id, which `steered` hands back so the
   * transcript can place that message.
   */
  toEngineSteer(taken: BotSteerTaken): BotSteer {
    return { id: taken.messageId, text: taken.text };
  }
}

/** A step's limit as the column and the response hold it: the time as ISO. */
function rateLimitRecordOf(step: BotToolStep): { system: string; resetAt: string } | null {
  return step.rateLimit
    ? { system: step.rateLimit.system, resetAt: step.rateLimit.resetAt.toISOString() }
    : null;
}

/** An event as the response carries it: the kind it is, with that kind's fields only. */
function toEventResponse(event: BotMessageEvent): BotMessageEventResponseDto {
  switch (event.kind) {
    case 'approval':
      return Object.assign(new BotApprovalEventResponseDto(), event);
    case 'question':
      return Object.assign(new BotQuestionEventResponseDto(), event);
    case 'form':
      return Object.assign(new BotFormEventResponseDto(), event);
    case 'routine':
      return Object.assign(new BotRoutineEventResponseDto(), event);
    case 'bot_message':
      return Object.assign(new BotPeerMessageEventResponseDto(), event);
    case 'bot_reply':
      return Object.assign(new BotPeerReplyEventResponseDto(), event);
    case 'session':
      return Object.assign(new BotSessionEventResponseDto(), event);
    case 'pull_request':
      return Object.assign(new BotPullRequestEventResponseDto(), event);
    case 'github_ask':
      return Object.assign(new BotGithubAskEventResponseDto(), event);
    case 'task':
      return Object.assign(new BotTaskEventResponseDto(), event);
    case 'goal':
      return Object.assign(new BotGoalEventResponseDto(), event);
    case 'loop':
      return Object.assign(new BotLoopEventResponseDto(), event);
    case 'check_back':
      return Object.assign(new BotCheckBackEventResponseDto(), event);
    case 'job':
      return Object.assign(new BotJobEventResponseDto(), event);
    case 'dream':
      return Object.assign(new BotDreamEventResponseDto(), event);
    case 'compaction':
      return Object.assign(new BotCompactionEventResponseDto(), event);
  }
}
