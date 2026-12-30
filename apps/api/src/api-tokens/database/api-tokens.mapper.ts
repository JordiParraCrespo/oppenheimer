import { Injectable } from '@nestjs/common';
import type { PersistenceMapper } from '@oppenheimer/backend-ddd';
import { ApiTokenEntity } from '../domain/api-token.entity';
import { ApiTokenOrmEntity } from './api-token.orm-entity';

@Injectable()
export class ApiTokenMapper implements PersistenceMapper<ApiTokenEntity, ApiTokenOrmEntity> {
  toPersistence(entity: ApiTokenEntity): ApiTokenOrmEntity {
    const record = new ApiTokenOrmEntity();
    record.id = entity.id;
    record.userId = entity.userId;
    record.name = entity.name;
    record.prefix = entity.prefix;
    record.tokenHash = entity.tokenHash;
    record.scopes = entity.scopes;
    record.organizationIds = entity.organizationIds;
    record.ipAllowlist = entity.ipAllowlist;
    record.expiresAt = entity.expiresAt;
    record.lastUsedAt = entity.lastUsedAt;
    record.revokedAt = entity.revokedAt;
    record.issuedAt = entity.issuedAt;
    record.createdAt = entity.createdAt;
    record.updatedAt = entity.updatedAt;
    return record;
  }

  toDomain(record: ApiTokenOrmEntity): ApiTokenEntity {
    return ApiTokenEntity.create({
      id: record.id,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      props: {
        userId: record.userId,
        name: record.name,
        prefix: record.prefix,
        tokenHash: record.tokenHash,
        scopes: record.scopes ?? [],
        organizationIds: record.organizationIds,
        ipAllowlist: record.ipAllowlist,
        expiresAt: record.expiresAt,
        lastUsedAt: record.lastUsedAt,
        revokedAt: record.revokedAt,
        issuedAt: record.issuedAt,
      },
    });
  }
}
