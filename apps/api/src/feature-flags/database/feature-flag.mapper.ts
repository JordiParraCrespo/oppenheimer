import { Injectable } from '@nestjs/common';
import type { PersistenceMapper } from '@oppenheimer/backend-ddd';
import { FeatureFlagEntity } from '../domain/feature-flag.entity';
import { FeatureFlagOrmEntity } from './feature-flag.orm-entity';

@Injectable()
export class FeatureFlagMapper
  implements PersistenceMapper<FeatureFlagEntity, FeatureFlagOrmEntity>
{
  toPersistence(entity: FeatureFlagEntity): FeatureFlagOrmEntity {
    const record = new FeatureFlagOrmEntity();
    record.id = entity.id;
    record.key = entity.key;
    record.enabled = entity.enabled;
    record.rules = entity.rules;
    record.fallthrough = entity.fallthrough;
    record.salt = entity.salt;
    record.updatedBy = entity.updatedBy;
    return record;
  }

  toDomain(record: FeatureFlagOrmEntity): FeatureFlagEntity {
    return FeatureFlagEntity.create({
      id: record.id,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      props: {
        key: record.key,
        enabled: record.enabled,
        rules: record.rules ?? [],
        fallthrough: record.fallthrough,
        salt: record.salt,
        updatedBy: record.updatedBy ?? null,
      },
    });
  }
}
