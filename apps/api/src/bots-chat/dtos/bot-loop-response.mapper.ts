import { Injectable } from '@nestjs/common';
import { BotLoopEntity } from '../domain/follow-ups/bot-loop.entity';
import { BotLoopResponseDto, BotLoopStateResponseDto } from './bot-loop.response.dto';

@Injectable()
export class BotLoopResponseMapper {
  toResponse(entity: BotLoopEntity): BotLoopResponseDto {
    const dto = new BotLoopResponseDto();
    dto.id = entity.id;
    dto.prompt = entity.prompt;
    dto.intervalMinutes = entity.intervalMinutes;
    dto.runs = entity.runs + 1;
    dto.nextRunAt = entity.nextRunAt?.toISOString() ?? null;
    dto.expiresAt = entity.expiresAt.toISOString();
    dto.createdAt = entity.createdAt.toISOString();
    return dto;
  }

  /** The loop a bot runs, or null under its key when it has none. */
  toStateResponse(loop: BotLoopEntity | null): BotLoopStateResponseDto {
    const dto = new BotLoopStateResponseDto();
    dto.loop = loop ? this.toResponse(loop) : null;
    return dto;
  }
}
