import { Injectable } from '@nestjs/common';
import type { PersistenceMapper } from '@oppenheimer/backend-ddd';
import { HostPairingTokenEntity } from '../domain/pairing/host-pairing-token.entity';
import { HostPairingTokenOrmEntity } from './host-pairing-token.orm-entity';

@Injectable()
export class HostPairingTokenMapper
  implements PersistenceMapper<HostPairingTokenEntity, HostPairingTokenOrmEntity>
{
  toPersistence(entity: HostPairingTokenEntity): HostPairingTokenOrmEntity {
    const record = new HostPairingTokenOrmEntity();
    record.id = entity.id;
    record.ownerUserId = entity.ownerUserId;
    record.intendedName = entity.intendedName;
    record.prefix = entity.prefix;
    record.tokenHash = entity.tokenHash;
    record.createdFromIp = entity.createdFromIp;
    record.redeemedFromIp = entity.redeemedFromIp;
    record.expiresAt = entity.expiresAt;
    record.revokedAt = entity.revokedAt;
    record.redeemedAt = entity.redeemedAt;
    record.redeemedHostId = entity.redeemedHostId;
    record.issuedVerified = entity.issuedVerified;
    return record;
  }

  toDomain(record: HostPairingTokenOrmEntity): HostPairingTokenEntity {
    return HostPairingTokenEntity.create({
      id: record.id,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      props: {
        ownerUserId: record.ownerUserId,
        intendedName: record.intendedName,
        prefix: record.prefix,
        tokenHash: record.tokenHash,
        createdFromIp: record.createdFromIp,
        redeemedFromIp: record.redeemedFromIp,
        expiresAt: record.expiresAt,
        revokedAt: record.revokedAt,
        redeemedAt: record.redeemedAt,
        redeemedHostId: record.redeemedHostId,
        issuedVerified: record.issuedVerified,
      },
    });
  }
}
