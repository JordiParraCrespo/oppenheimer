import { Injectable } from '@nestjs/common';
import type { PersistenceMapper } from '@oppenheimer/backend-ddd';
import { BotGroupEntity } from '../domain/sidebar/bot-group.entity';
import { BotGroupOrmEntity } from './bot-group.orm-entity';

@Injectable()
export class BotGroupMapper implements PersistenceMapper<BotGroupEntity, BotGroupOrmEntity> {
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
}
