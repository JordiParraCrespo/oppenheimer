import { Injectable } from '@nestjs/common';
import type { PersistenceMapper } from '@oppenheimer/backend-ddd';
import { MilestoneEntity } from '../domain/milestone.entity';
import { MilestoneOrmEntity } from './milestone.orm-entity';

@Injectable()
export class MilestoneMapper implements PersistenceMapper<MilestoneEntity, MilestoneOrmEntity> {
  toPersistence(entity: MilestoneEntity): MilestoneOrmEntity {
    const record = new MilestoneOrmEntity();
    record.id = entity.id;
    record.organizationId = entity.organizationId;
    record.projectId = entity.projectId;
    record.name = entity.name;
    record.startDate = entity.startDate;
    record.targetDate = entity.targetDate;
    record.createdByUserId = entity.createdByUserId;
    record.version = entity.version;
    record.idempotencyKey = entity.idempotencyKey;
    return record;
  }

  toDomain(record: MilestoneOrmEntity): MilestoneEntity {
    return MilestoneEntity.create({
      id: record.id,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      props: {
        organizationId: record.organizationId,
        projectId: record.projectId,
        name: record.name,
        startDate: record.startDate ?? null,
        targetDate: record.targetDate ?? null,
        createdByUserId: record.createdByUserId ?? null,
        version: record.version,
        idempotencyKey: record.idempotencyKey ?? null,
      },
    });
  }
}
