import { Injectable } from '@nestjs/common';
import { toPageMeta } from '@oppenheimer/backend-core';
import type { ResponseMapper } from '@oppenheimer/backend-ddd';
import { BotGroupEntity } from '../domain/sidebar/bot-group.entity';
import { BotGroupResponseDto } from './bot-group.response.dto';
import { BotGroupPageResponseDto } from './bot-page.response.dto';

@Injectable()
export class BotGroupResponseMapper implements ResponseMapper<BotGroupEntity, BotGroupResponseDto> {
  /** Page `page` of the list, `limit` rows each. */
  toPageResponse(
    found: { items: readonly BotGroupEntity[]; total: number },
    page: number,
    limit: number,
  ): BotGroupPageResponseDto {
    const dto = new BotGroupPageResponseDto();
    dto.data = found.items.map((row) => this.toResponse(row));
    dto.meta = toPageMeta({ count: found.total, page, limit });
    return dto;
  }

  toResponse(entity: BotGroupEntity): BotGroupResponseDto {
    const dto = new BotGroupResponseDto();
    dto.id = entity.id;
    dto.name = entity.name;
    dto.position = entity.position;
    dto.createdAt = entity.createdAt.toISOString();
    dto.updatedAt = entity.updatedAt.toISOString();
    return dto;
  }
}
