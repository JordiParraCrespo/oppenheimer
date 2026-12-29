import { Injectable } from '@nestjs/common';
import type { PersistenceMapper } from '@oppenheimer/backend-ddd';
import { RoleEntity } from '../domain/role.entity';
import { Permission } from '../domain/value-objects/permission.value-object';
import { RoleOrmEntity } from './role.orm-entity';

@Injectable()
export class RoleMapper implements PersistenceMapper<RoleEntity, RoleOrmEntity> {
  toPersistence(entity: RoleEntity): RoleOrmEntity {
    const record = new RoleOrmEntity();
    record.id = entity.id;
    record.name = entity.name;
    record.description = entity.description;
    record.isSystem = entity.isSystem;
    record.organizationId = entity.organizationId;
    record.permissions = entity.permissions.map((permission) => permission.toDefinition());
    return record;
  }

  toDomain(record: RoleOrmEntity): RoleEntity {
    return RoleEntity.create({
      id: record.id,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      props: {
        name: record.name,
        description: record.description,
        isSystem: record.isSystem,
        organizationId: record.organizationId ?? null,
        permissions: (record.permissions ?? []).map((definition) =>
          Permission.fromDefinition(definition),
        ),
      },
    });
  }
}
