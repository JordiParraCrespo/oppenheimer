import { Injectable } from '@nestjs/common';
import type { Mapper } from '@oppenheimer/backend-ddd';
import { BotGroupOrmEntity } from './database/bot-group.orm-entity';
import { BotGroupEntity } from './domain/sidebar/bot-group.entity';
import { BotGroupResponseDto } from './dtos/bot-group.response.dto';
import { BotGroupPageResponseDto, botListMetaOf } from './dtos/bot-page.response.dto';

@Injectable()
export class BotGroupMapper
  implements Mapper<BotGroupEntity, BotGroupOrmEntity, BotGroupResponseDto>
{
  toPersistence(entity: BotGroupEntity): BotGroupOrmEntity {
    const record = new BotGroupOrmEntity();
    record.id = entity.id;
    record.organizationId = entity.organizationId;
    record.name = entity.name;
    record.position = entity.position;
    return record;
  }

  toDomain(record: BotGroupOrmEntity): BotGroupEntity {
    return BotGroupEntity.create({
      id: record.id,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      props: {
        organizationId: record.organizationId,
        name: record.name,
        position: record.position,
      },
    });
  }

  /** Page `page` of the list, `limit` rows each. */
  toPageResponse(
    found: { items: readonly BotGroupEntity[]; total: number },
    page: number,
    limit: number,
  ): BotGroupPageResponseDto {
    const dto = new BotGroupPageResponseDto();
    dto.data = found.items.map((row) => this.toResponse(row));
    dto.meta = botListMetaOf(found.total, page, limit);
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
