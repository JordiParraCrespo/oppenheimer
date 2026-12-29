import { Injectable } from '@nestjs/common';
import type { PersistenceMapper } from '@oppenheimer/backend-ddd';
import { CalendarEventEntity } from '../domain/calendar-event.entity';
import { CalendarEventOrmEntity } from './calendar-event.orm-entity';

@Injectable()
export class CalendarEventMapper
  implements PersistenceMapper<CalendarEventEntity, CalendarEventOrmEntity>
{
  toPersistence(entity: CalendarEventEntity): CalendarEventOrmEntity {
    const record = new CalendarEventOrmEntity();
    record.id = entity.id;
    record.organizationId = entity.organizationId;
    record.title = entity.title;
    record.notes = entity.notes;
    record.date = entity.date;
    record.allDay = entity.allDay;
    record.startTime = entity.startTime;
    record.endTime = entity.endTime;
    record.busy = entity.busy;
    record.createdByUserId = entity.createdByUserId;
    return record;
  }

  toDomain(record: CalendarEventOrmEntity): CalendarEventEntity {
    return CalendarEventEntity.create({
      id: record.id,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
      props: {
        organizationId: record.organizationId,
        title: record.title,
        notes: record.notes ?? '',
        date: record.date,
        allDay: record.allDay,
        startTime: record.startTime ?? null,
        endTime: record.endTime ?? null,
        busy: record.busy,
        createdByUserId: record.createdByUserId ?? null,
      },
    });
  }
}
