import { Injectable } from '@nestjs/common';
import type { PersistenceMapper } from '@oppenheimer/backend-ddd';
import { FlagSegmentEntity } from '../domain/flag-segment.entity';
import { FlagSegmentOrmEntity } from './flag-segment.orm-entity';

@Injectable()
export class FlagSegmentMapper
  implements PersistenceMapper<FlagSegmentEntity, FlagSegmentOrmEntity>
{
  toPersistence(entity: FlagSegmentEntity): FlagSegmentOrmEntity {
    const record = new FlagSegmentOrmEntity();
    record.id = entity.id;
    record.key = entity.key;
    record.name = entity.name;
    record.description = entity.description;
    record.conditions = entity.conditions;
    record.updatedBy = entity.updatedBy;
    return record;
  }

  toDomain(record: FlagSegmentOrmEntity): FlagSegmentEntity {
    return FlagSegmentEntity.create({
      id: record.id,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      props: {
        key: record.key,
        name: record.name,
        description: record.description ?? null,
        conditions: record.conditions ?? [],
        updatedBy: record.updatedBy ?? null,
      },
    });
  }
}
