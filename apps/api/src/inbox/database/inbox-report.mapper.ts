import { Injectable } from '@nestjs/common';
import type { PersistenceMapper } from '@oppenheimer/backend-ddd';
import type { InboxReportStatus } from '@oppenheimer/shared';
import { InboxReportEntity } from '../domain/inbox-report.entity';
import { InboxReportOrmEntity } from './inbox-report.orm-entity';

@Injectable()
export class InboxReportMapper
  implements PersistenceMapper<InboxReportEntity, InboxReportOrmEntity>
{
  toPersistence(entity: InboxReportEntity): InboxReportOrmEntity {
    const record = new InboxReportOrmEntity();
    record.id = entity.id;
    record.organizationId = entity.organizationId;
    record.createdByUserId = entity.createdByUserId;
    record.title = entity.title;
    record.body = entity.body;
    record.source = entity.source;
    record.link = entity.link;
    record.images = entity.images.map((image) => ({ ...image }));
    record.status = entity.status;
    record.answer = entity.answer;
    record.answeredByUserId = entity.answeredByUserId;
    record.answeredAt = entity.answeredAt;
    return record;
  }

  toDomain(record: InboxReportOrmEntity): InboxReportEntity {
    return InboxReportEntity.create({
      id: record.id,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      props: {
        organizationId: record.organizationId,
        createdByUserId: record.createdByUserId,
        title: record.title,
        body: record.body,
        source: record.source,
        link: record.link,
        images: record.images.map((image) => ({ ...image })),
        status: record.status as InboxReportStatus,
        answer: record.answer,
        answeredByUserId: record.answeredByUserId,
        answeredAt: record.answeredAt,
      },
    });
  }
}
