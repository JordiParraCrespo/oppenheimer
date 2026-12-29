import { Injectable } from '@nestjs/common';
import type { PersistenceMapper } from '@oppenheimer/backend-ddd';
import type { BotAuthor } from '@oppenheimer/shared';
import { BotMemoryFactEntity } from '../domain/memory/bot-memory-fact.entity';
import { memoryScopeOf, memoryTierOf } from '../domain/memory/memory-fact-place.policy';
import { BotMemoryFactOrmEntity } from './bot-memory-fact.orm-entity';

@Injectable()
export class BotMemoryFactMapper
  implements PersistenceMapper<BotMemoryFactEntity, BotMemoryFactOrmEntity>
{
  toPersistence(entity: BotMemoryFactEntity): BotMemoryFactOrmEntity {
    const record = new BotMemoryFactOrmEntity();
    record.id = entity.id;
    record.organizationId = entity.organizationId;
    record.botId = entity.botId;
    record.content = entity.content;
    record.source = entity.source;
    record.tier = entity.tier;
    record.scope = entity.scope;
    return record;
  }

  toDomain(record: BotMemoryFactOrmEntity): BotMemoryFactEntity {
    return BotMemoryFactEntity.create({
      id: record.id,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      props: {
        organizationId: record.organizationId,
        botId: record.botId,
        content: record.content,
        source: record.source as BotAuthor,
        tier: memoryTierOf(record.tier),
        scope: memoryScopeOf(record.scope),
      },
    });
  }
}
