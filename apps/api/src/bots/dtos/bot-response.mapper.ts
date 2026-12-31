import { Injectable } from '@nestjs/common';
import { toPageMeta } from '@oppenheimer/backend-core';
import type { ResponseMapper } from '@oppenheimer/backend-ddd';
import { BotEntity } from '../domain/bot.entity';
import { BotResponseDto } from './bot.response.dto';
import { BotPageResponseDto } from './bot-page.response.dto';

@Injectable()
export class BotResponseMapper implements ResponseMapper<BotEntity, BotResponseDto> {
  /** Page `page` of the list, `limit` rows each. */
  toPageResponse(
    found: { items: readonly BotEntity[]; total: number },
    page: number,
    limit: number,
  ): BotPageResponseDto {
    const dto = new BotPageResponseDto();
    dto.data = found.items.map((row) => this.toResponse(row));
    dto.meta = toPageMeta({ count: found.total, page, limit });
    return dto;
  }

  toResponse(entity: BotEntity): BotResponseDto {
    const dto = new BotResponseDto();
    dto.id = entity.id;
    dto.name = entity.name;
    dto.description = entity.description;
    dto.avatarColor = entity.avatarColor;
    dto.avatarFace = entity.avatarFace ? { ...entity.avatarFace } : null;
    dto.groupId = entity.groupId;
    dto.position = entity.position;
    dto.homeHostId = entity.homeHostId;
    dto.provider = entity.provider;
    dto.model = entity.model;
    dto.effort = entity.effort;
    dto.permission = entity.permission;
    dto.createdByBotId = entity.createdByBotId;
    dto.learnAutomatically = entity.learnAutomatically;
    dto.runtime = entity.runtime;
    dto.urgentNoticesTo = entity.urgentNoticesTo;
    dto.sections = [...entity.sections];
    dto.createdAt = entity.createdAt.toISOString();
    dto.updatedAt = entity.updatedAt.toISOString();
    dto.lastActivityAt = (entity.lastMessageAt ?? entity.updatedAt).toISOString();
    dto.lastMessagePreview = entity.lastMessagePreview;
    dto.unread = entity.hasUnreadMessage;
    return dto;
  }
}
