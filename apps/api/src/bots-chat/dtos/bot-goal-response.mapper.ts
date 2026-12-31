import { Injectable } from '@nestjs/common';
import { BotGoalEntity } from '../domain/follow-ups/bot-goal.entity';
import { BotGoalResponseDto, BotGoalStateResponseDto } from './bot-goal.response.dto';

@Injectable()
export class BotGoalResponseMapper {
  toResponse(entity: BotGoalEntity): BotGoalResponseDto {
    const dto = new BotGoalResponseDto();
    dto.id = entity.id;
    dto.objective = entity.objective;
    dto.continuations = entity.continuations;
    dto.limit = entity.limit;
    dto.tokensUsed = entity.tokensUsed;
    dto.tokenBudget = entity.tokenBudget;
    dto.paused = entity.paused
      ? {
          reason: entity.paused.reason,
          note: entity.paused.note,
          at: entity.paused.at.toISOString(),
        }
      : null;
    dto.createdAt = entity.createdAt.toISOString();
    dto.waiting = entity.waiting
      ? { system: entity.waiting.system, until: entity.waiting.resetAt.toISOString() }
      : null;
    return dto;
  }

  /** The goal a bot works toward, or null under its key when it has none. */
  toStateResponse(goal: BotGoalEntity | null): BotGoalStateResponseDto {
    const dto = new BotGoalStateResponseDto();
    dto.goal = goal ? this.toResponse(goal) : null;
    return dto;
  }
}
