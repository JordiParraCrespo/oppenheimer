import { Injectable } from '@nestjs/common';
import type { PersistenceMapper } from '@oppenheimer/backend-ddd';
import { SessionShareEntity } from '../domain/sharing/session-share.entity';
import { SessionShareOrmEntity } from './session-share.orm-entity';

/** A session's share between its domain and persistence shapes. */
@Injectable()
export class SessionShareMapper
  implements PersistenceMapper<SessionShareEntity, SessionShareOrmEntity>
{
  toPersistence(entity: SessionShareEntity): SessionShareOrmEntity {
    const record = new SessionShareOrmEntity();
    record.id = entity.id;
    record.organizationId = entity.organizationId;
    record.sessionId = entity.sessionId;
    record.sharedByUserId = entity.sharedByUserId;
    record.slug = entity.slug;
    record.audience = entity.audience;
    record.access = entity.access;
    record.people = entity.people;
    record.expiresAt = entity.expiresAt;
    return record;
  }

  toDomain(record: SessionShareOrmEntity): SessionShareEntity {
    return SessionShareEntity.create({
      id: record.id,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      props: {
        organizationId: record.organizationId,
        sessionId: record.sessionId,
        sharedByUserId: record.sharedByUserId,
        slug: record.slug,
        audience: record.audience,
        access: record.access,
        people: record.people ?? [],
        expiresAt: record.expiresAt,
      },
    });
  }
}
