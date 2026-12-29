import { Injectable } from '@nestjs/common';
import type { BotMemoryDream } from '@oppenheimer/shared';
import type { DreamState, StoredDream } from '../domain/memory/bot-dream.policy';
import {
  BotMemoryDreamResponseDto,
  BotMemoryDreamStateResponseDto,
} from './bot-memory-dream.response.dto';

@Injectable()
export class BotMemoryDreamResponseMapper {
  toResponse(dream: StoredDream): BotMemoryDreamResponseDto {
    const dto = new BotMemoryDreamResponseDto();
    const shape: BotMemoryDream = {
      id: dream.id,
      factsBefore: dream.factsBefore,
      factsAfter: dream.factsAfter,
      note: dream.note,
      createdAt: dream.createdAt.toISOString(),
      undoneAt: dream.undoneAt?.toISOString() ?? null,
    };
    return Object.assign(dto, shape);
  }

  toState(state: DreamState): BotMemoryDreamStateResponseDto {
    const dto = new BotMemoryDreamStateResponseDto();
    dto.latest = state.latest ? this.toResponse(state.latest) : null;
    dto.pending = state.pending;
    return dto;
  }
}
