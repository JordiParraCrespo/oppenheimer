import { Injectable } from '@nestjs/common';
import type { ResponseMapper } from '@oppenheimer/backend-ddd';
import {
  BotTurnEntity,
  type BotTurnPlanLimits,
  type BotTurnPlanWindow,
} from '../domain/turns/bot-turn.entity';
import { BotActivityResponseDto } from './bot-activity.response.dto';
import { type BotTurnPlanLimitsDto, BotTurnResponseDto } from './bot-turn.response.dto';

/** The plan's windows as the response says them: resets as ISO 8601. */
function planLimitsResponseOf(limits: BotTurnPlanLimits | null): BotTurnPlanLimitsDto | null {
  if (!limits) return null;
  const window = (w: BotTurnPlanWindow | null) =>
    w ? { usedPercent: w.usedPercent, resetsAt: w.resetsAt?.toISOString() ?? null } : null;
  return { fiveHour: window(limits.fiveHour), sevenDay: window(limits.sevenDay) };
}

@Injectable()
export class BotTurnResponseMapper implements ResponseMapper<BotTurnEntity, BotTurnResponseDto> {
  /** Which bots are working and which wait on you, as `GET /bot-activity` answers it. */
  toActivityResponse(activity: {
    working: readonly string[];
    waitingOnYou: readonly string[];
  }): BotActivityResponseDto {
    const dto = new BotActivityResponseDto();
    dto.working = [...activity.working];
    dto.waitingOnYou = [...activity.waitingOnYou];
    return dto;
  }

  toResponse(entity: BotTurnEntity): BotTurnResponseDto {
    const dto = new BotTurnResponseDto();
    dto.id = entity.id;
    dto.status = entity.status;
    dto.provider = entity.provider;
    dto.model = entity.model;
    dto.error = entity.error;
    dto.failure = entity.failure;
    dto.inputTokens = entity.inputTokens;
    dto.outputTokens = entity.outputTokens;
    dto.contextTokens = entity.context?.tokens ?? null;
    dto.contextWindow = entity.context?.window ?? null;
    dto.planLimits = planLimitsResponseOf(entity.planLimits);
    dto.cancelRequested = entity.cancelRequestedAt !== null;
    dto.steer = entity.steer;
    dto.createdAt = entity.createdAt.toISOString();
    dto.startedAt = entity.startedAt?.toISOString() ?? null;
    dto.endedAt = entity.endedAt?.toISOString() ?? null;
    return dto;
  }
}
