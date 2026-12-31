import { Injectable } from '@nestjs/common';
import type { ResponseMapper } from '@oppenheimer/backend-ddd';
import type { BotMessageEvent } from '@oppenheimer/shared';
import { BotMessageEntity, type BotToolStep } from '../domain/messages/bot-message.entity';
import { BotAttachmentResponseDto } from './bot-attachment.response.dto';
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
} from './bot-message.response.dto';

/** A step's limit as the response holds it: the time as ISO. */
function rateLimitResponseOf(step: BotToolStep): { system: string; resetAt: string } | null {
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

@Injectable()
export class BotMessageResponseMapper
  implements ResponseMapper<BotMessageEntity, BotMessageResponseDto>
{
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
      rateLimit: rateLimitResponseOf(step),
      outcome: step.outcome,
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
}
