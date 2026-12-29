import { Injectable } from '@nestjs/common';
import type { PersistenceMapper } from '@oppenheimer/backend-ddd';
import type { BotToolDecision } from '@oppenheimer/shared';
import { BotToolPermissionEntity } from '../domain/approvals/bot-tool-permission.entity';
import { BotToolPermissionOrmEntity } from './bot-tool-permission.orm-entity';

@Injectable()
export class BotToolPermissionMapper
  implements PersistenceMapper<BotToolPermissionEntity, BotToolPermissionOrmEntity>
{
  toPersistence(entity: BotToolPermissionEntity): BotToolPermissionOrmEntity {
    const record = new BotToolPermissionOrmEntity();
    record.id = entity.id;
    record.organizationId = entity.organizationId;
    record.botId = entity.botId;
    record.tool = entity.tool;
    record.decision = entity.decision;
    record.subjectKind = entity.subject?.kind ?? null;
    record.subjectKey = entity.subject?.key ?? null;
    record.subjectLabel = entity.subject?.label ?? null;
    record.createdByUserId = entity.createdByUserId;
    return record;
  }

  toDomain(record: BotToolPermissionOrmEntity): BotToolPermissionEntity {
    return BotToolPermissionEntity.create({
      id: record.id,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      props: {
        organizationId: record.organizationId,
        botId: record.botId,
        tool: record.tool,
        decision: record.decision as BotToolDecision,
        subject:
          record.subjectKind && record.subjectKey && record.subjectLabel
            ? { kind: record.subjectKind, key: record.subjectKey, label: record.subjectLabel }
            : null,
        createdByUserId: record.createdByUserId,
      },
    });
  }
}
