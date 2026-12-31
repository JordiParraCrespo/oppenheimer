import { Injectable } from '@nestjs/common';
import type { PersistenceMapper } from '@oppenheimer/backend-ddd';
import { BOT_AUTHORS } from '@oppenheimer/shared';
import { BotSkillEntity } from '../domain/skills/bot-skill.entity';
import { BotSkillOrmEntity } from './bot-skill.orm-entity';

@Injectable()
export class BotSkillMapper implements PersistenceMapper<BotSkillEntity, BotSkillOrmEntity> {
  toPersistence(entity: BotSkillEntity): BotSkillOrmEntity {
    const record = new BotSkillOrmEntity();
    record.id = entity.id;
    record.organizationId = entity.organizationId;
    record.botId = entity.botId;
    record.name = entity.name;
    record.description = entity.description;
    record.body = entity.body;
    record.userInvocable = entity.userInvocable;
    record.modelInvocable = entity.modelInvocable;
    record.source = entity.source;
    record.pinned = entity.pinned;
    record.archivedAt = entity.archivedAt;
    record.lastUsedAt = entity.lastUsedAt;
    record.revision = entity.revision;
    return record;
  }

  toDomain(record: BotSkillOrmEntity): BotSkillEntity {
    return BotSkillEntity.create({
      id: record.id,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      props: {
        organizationId: record.organizationId,
        botId: record.botId,
        name: record.name,
        description: record.description,
        body: record.body,
        userInvocable: record.userInvocable,
        modelInvocable: record.modelInvocable,
        source: BOT_AUTHORS.find((known) => known === record.source) ?? 'user',
        pinned: record.pinned,
        archivedAt: record.archivedAt,
        lastUsedAt: record.lastUsedAt,
        revision: record.revision,
      },
    });
  }
}
