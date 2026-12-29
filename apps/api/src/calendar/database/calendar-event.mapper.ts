import { Injectable } from '@nestjs/common';
import type { Mapper } from '@oppenheimer/backend-ddd';
import type { ListPage } from '../config/list-page';
import { toListPageResponse } from '../config/list-page.dto';
import { calendarEventCursor } from './application/calendar-event-cursor.policy';
import { CalendarEventOrmEntity } from './database/calendar-event.orm-entity';
import { CalendarEventEntity } from './domain/calendar-event.entity';
import type { CalendarEventPageResponseDto } from './dtos/calendar-event.response.dto';
import { CalendarEventResponseDto } from './dtos/calendar-event.response.dto';
import {
  type GoogleCalendarAccountReadResponseDto,
  GoogleCalendarEventResponseDto,
  GoogleCalendarEventsResponseDto,
} from './dtos/google-calendar-events.response.dto';
import type { ProviderCalendarEvent } from './infrastructure/calendar-provider.port';

/** A provider's event, and the connection it was read from. */
export interface ConnectionCalendarEvent {
  connectionId: string;
  event: ProviderCalendarEvent;
}

@Injectable()
export class CalendarEventMapper
  implements Mapper<CalendarEventEntity, CalendarEventOrmEntity, CalendarEventResponseDto>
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

  toResponse(entity: CalendarEventEntity): CalendarEventResponseDto {
    const dto = new CalendarEventResponseDto();
    dto.id = entity.id;
    dto.source = 'personal';
    dto.title = entity.title;
    dto.notes = entity.notes;
    dto.date = entity.date;
    dto.allDay = entity.allDay;
    dto.startTime = entity.startTime;
    dto.endTime = entity.endTime;
    dto.busy = entity.busy;
    dto.url = null;
    dto.meetingUrl = null;
    return dto;
  }

  /** Every account's read: the events, deduplicated already, and how each account went. */
  toGoogleResponse(read: {
    events: readonly ConnectionCalendarEvent[];
    accounts: readonly GoogleCalendarAccountReadResponseDto[];
  }): GoogleCalendarEventsResponseDto {
    const dto = new GoogleCalendarEventsResponseDto();
    dto.events = read.events.map(({ connectionId, event }) =>
      this.fromProvider(event, connectionId),
    );
    dto.accounts = read.accounts.map(({ id, status, stoppedShort }) => ({
      id,
      status,
      stoppedShort,
    }));
    return dto;
  }

  /** A provider's event in the same shape, read-only, tagged with its account. */
  private fromProvider(
    event: ProviderCalendarEvent,
    connectionId: string,
  ): GoogleCalendarEventResponseDto {
    const dto = new GoogleCalendarEventResponseDto();
    dto.connectionId = connectionId;
    dto.id = event.id;
    dto.source = 'google';
    dto.title = event.title;
    dto.notes = '';
    dto.date = event.date;
    dto.allDay = event.allDay;
    dto.startTime = event.startTime;
    dto.endTime = event.endTime;
    dto.busy = event.busy;
    dto.url = event.url;
    dto.meetingUrl = event.meetingUrl;
    return dto;
  }

  toPageResponse(page: ListPage<CalendarEventEntity>, limit: number): CalendarEventPageResponseDto {
    return toListPageResponse(page, limit, calendarEventCursor.encode, (row) =>
      this.toResponse(row),
    );
  }
}
