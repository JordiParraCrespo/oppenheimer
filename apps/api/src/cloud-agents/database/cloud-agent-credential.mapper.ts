import { Injectable } from '@nestjs/common';
import type { PersistenceMapper } from '@oppenheimer/backend-ddd';
import { CloudAgentCredentialEntity } from '../domain/cloud-agent-credential.entity';
import { CloudAgentCredentialOrmEntity } from './cloud-agent-credential.orm-entity';

@Injectable()
export class CloudAgentCredentialMapper
  implements PersistenceMapper<CloudAgentCredentialEntity, CloudAgentCredentialOrmEntity>
{
  toPersistence(entity: CloudAgentCredentialEntity): CloudAgentCredentialOrmEntity {
    const record = new CloudAgentCredentialOrmEntity();
    record.id = entity.id;
    record.organizationId = entity.organizationId;
    record.userId = entity.userId;
    record.provider = entity.provider;
    record.sealedKey = entity.sealedKey;
    record.keyHint = entity.keyHint;
    record.keyName = entity.keyName;
    record.accountEmail = entity.accountEmail;
    record.accountId = entity.accountId;
    return record;
  }

  toDomain(record: CloudAgentCredentialOrmEntity): CloudAgentCredentialEntity {
    return CloudAgentCredentialEntity.create({
      id: record.id,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      props: {
        organizationId: record.organizationId,
        userId: record.userId,
        provider: record.provider,
        sealedKey: record.sealedKey,
        keyHint: record.keyHint,
        keyName: record.keyName,
        accountEmail: record.accountEmail,
        accountId: record.accountId,
      },
    });
  }
}
