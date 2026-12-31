import { Injectable } from '@nestjs/common';
import type { PersistenceMapper } from '@oppenheimer/backend-ddd';
import type { InboxMark } from '@oppenheimer/shared';
import { InboxMarkEntity } from '../domain/inbox-mark.entity';
import { InboxMarkOrmEntity } from './inbox-mark.orm-entity';

@Injectable()
export class InboxMarkMapper implements PersistenceMapper<InboxMarkEntity, InboxMarkOrmEntity> {
  toPersistence(entity: InboxMarkEntity): InboxMarkOrmEntity {
    const record = new InboxMarkOrmEntity();
    record.id = entity.id;
    record.organizationId = entity.organizationId;
    record.userId = entity.userId;
    record.itemKey = entity.itemKey;
    record.mark = entity.mark;
    record.until = entity.until;
    record.updatedAt = entity.updatedAt;
    return record;
  }

  toDomain(record: InboxMarkOrmEntity): InboxMarkEntity {
    return InboxMarkEntity.create({
      id: record.id,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      props: {
        organizationId: record.organizationId,
        userId: record.userId,
        itemKey: record.itemKey,
        mark: record.mark as InboxMark,
        until: record.until,
      },
    });
  }
}
