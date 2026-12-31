import { Injectable } from '@nestjs/common';
import type { PersistenceMapper } from '@oppenheimer/backend-ddd';
import { type ModelProvider } from '@oppenheimer/shared';
import { ModelProviderCredentialEntity } from '../domain/model-access/model-provider-credential.entity';
import { ModelProviderCredentialOrmEntity } from './model-provider-credential.orm-entity';

@Injectable()
export class ModelProviderCredentialMapper
  implements PersistenceMapper<ModelProviderCredentialEntity, ModelProviderCredentialOrmEntity>
{
  toPersistence(entity: ModelProviderCredentialEntity): ModelProviderCredentialOrmEntity {
    const record = new ModelProviderCredentialOrmEntity();
    record.id = entity.id;
    record.organizationId = entity.organizationId;
    record.provider = entity.provider;
    record.sealedKey = entity.sealedKey;
    record.keyHint = entity.keyHint;
    record.updatedByUserId = entity.updatedByUserId;
    record.markedDefault = entity.markedDefault;
    record.position = entity.position;
    record.spentAt = entity.spentAt;
    record.updatedAt = entity.updatedAt;
    return record;
  }

  toDomain(record: ModelProviderCredentialOrmEntity): ModelProviderCredentialEntity {
    return ModelProviderCredentialEntity.create({
      id: record.id,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      props: {
        organizationId: record.organizationId,
        provider: record.provider as ModelProvider,
        sealedKey: record.sealedKey,
        keyHint: record.keyHint,
        updatedByUserId: record.updatedByUserId,
        markedDefault: record.markedDefault,
        position: record.position,
        spentAt: record.spentAt,
      },
    });
  }
}
