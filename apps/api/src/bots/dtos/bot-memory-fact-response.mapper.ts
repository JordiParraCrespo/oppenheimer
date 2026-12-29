import { Injectable } from '@nestjs/common';
import type { ResponseMapper } from '@oppenheimer/backend-ddd';
import type { ListPage } from '../../config/list-page';
import { toListPageResponse } from '../../config/list-page.dto';
import { botMemoryCursor } from '../application/memory/bot-memory-cursor.policy';
import { BotMemoryFactEntity } from '../domain/memory/bot-memory-fact.entity';
import type { BotMemoryFactPageResponseDto } from './bot-memory-fact.response.dto';
import { BotMemoryFactResponseDto } from './bot-memory-fact.response.dto';

@Injectable()
export class BotMemoryFactResponseMapper
  implements ResponseMapper<BotMemoryFactEntity, BotMemoryFactResponseDto>
{
  toResponse(entity: BotMemoryFactEntity): BotMemoryFactResponseDto {
    const dto = new BotMemoryFactResponseDto();
    dto.id = entity.id;
    dto.content = entity.content;
    dto.source = entity.source;
    dto.tier = entity.tier;
    dto.scope = entity.scope;
    dto.botId = entity.botId;
    dto.createdAt = entity.createdAt.toISOString();
    dto.updatedAt = entity.updatedAt.toISOString();
    return dto;
  }

  toPageResponse(page: ListPage<BotMemoryFactEntity>, limit: number): BotMemoryFactPageResponseDto {
    return toListPageResponse(page, limit, botMemoryCursor.encode, (row) => this.toResponse(row));
  }
}
