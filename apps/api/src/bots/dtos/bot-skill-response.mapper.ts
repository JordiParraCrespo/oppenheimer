import { Injectable } from '@nestjs/common';
import type { ResponseMapper } from '@oppenheimer/backend-ddd';
import { BotSkillEntity } from '../domain/skills/bot-skill.entity';
import { BotSkillResponseDto } from './bot-skill.response.dto';

@Injectable()
export class BotSkillResponseMapper implements ResponseMapper<BotSkillEntity, BotSkillResponseDto> {
  toResponse(entity: BotSkillEntity): BotSkillResponseDto {
    const dto = new BotSkillResponseDto();
    dto.id = entity.id;
    dto.name = entity.name;
    dto.description = entity.description;
    dto.body = entity.body;
    dto.userInvocable = entity.userInvocable;
    dto.modelInvocable = entity.modelInvocable;
    dto.source = entity.source;
    dto.pinned = entity.pinned;
    dto.archivedAt = entity.archivedAt?.toISOString() ?? null;
    dto.lastUsedAt = entity.lastUsedAt?.toISOString() ?? null;
    dto.revision = entity.revision;
    dto.createdAt = entity.createdAt.toISOString();
    dto.updatedAt = entity.updatedAt.toISOString();
    return dto;
  }
}
