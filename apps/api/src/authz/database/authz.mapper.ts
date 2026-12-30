import { Injectable } from '@nestjs/common';
import type { PersistenceMapper } from '@oppenheimer/backend-ddd';
import { AccessGrantEntity } from '../domain/access-grant.entity';
import { AccessGrantOrmEntity } from './access-grant.orm-entity';

@Injectable()
export class AccessGrantMapper
  implements PersistenceMapper<AccessGrantEntity, AccessGrantOrmEntity>
{
  toPersistence(entity: AccessGrantEntity): AccessGrantOrmEntity {
    const record = new AccessGrantOrmEntity();
    record.id = entity.id;
    record.organizationId = entity.organizationId;
    record.principalType = entity.principalType;
    record.principalId = entity.principalId;
    record.resourceType = entity.resourceType;
    record.resourceId = entity.resourceId;
    record.grantedBy = entity.grantedBy;
    record.expiresAt = entity.expiresAt;
    return record;
  }

  toDomain(record: AccessGrantOrmEntity): AccessGrantEntity {
    return AccessGrantEntity.create({
      id: record.id,
      createdAt: record.createdAt,
      // The table is append-only, so there is no separate updated timestamp.
      updatedAt: record.createdAt,
      props: {
        organizationId: record.organizationId,
        principalType: record.principalType,
        principalId: record.principalId,
        resourceType: record.resourceType,
        resourceId: record.resourceId,
        grantedBy: record.grantedBy,
        expiresAt: record.expiresAt,
      },
    });
  }
}
