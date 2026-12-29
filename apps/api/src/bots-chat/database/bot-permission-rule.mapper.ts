import { Injectable } from '@nestjs/common';
import type { PersistenceMapper } from '@oppenheimer/backend-ddd';
import type { BotPermissionRuleEffect } from '@oppenheimer/shared';
import { BotPermissionRuleEntity } from '../domain/approvals/bot-permission-rule.entity';
import { BotPermissionRuleOrmEntity } from './bot-permission-rule.orm-entity';

@Injectable()
export class BotPermissionRuleMapper
  implements PersistenceMapper<BotPermissionRuleEntity, BotPermissionRuleOrmEntity>
{
  toPersistence(entity: BotPermissionRuleEntity): BotPermissionRuleOrmEntity {
    const record = new BotPermissionRuleOrmEntity();
    record.id = entity.id;
    record.organizationId = entity.organizationId;
    record.botId = entity.botId;
    record.effect = entity.effect;
    record.text = entity.text;
    record.createdByUserId = entity.createdByUserId;
    return record;
  }

  toDomain(record: BotPermissionRuleOrmEntity): BotPermissionRuleEntity {
    return BotPermissionRuleEntity.create({
      id: record.id,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      props: {
        organizationId: record.organizationId,
        botId: record.botId,
        effect: record.effect as BotPermissionRuleEffect,
        text: record.text,
        createdByUserId: record.createdByUserId,
      },
    });
  }
}
