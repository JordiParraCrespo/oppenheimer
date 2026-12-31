import { Injectable } from '@nestjs/common';
import type { ResponseMapper } from '@oppenheimer/backend-ddd';
import type { ListPage } from '../../config/list-page';
import { toListPageResponse } from '../../config/list-page.dto';
import { calendarEventCursor } from '../application/calendar-event-cursor.policy';
import type { CalendarEventEntity } from '../domain/calendar-event.entity';
import type {
  ConnectionCalendarEvent,
  ProviderCalendarEvent,
} from '../infrastructure/calendar-provider.port';
import type { CalendarEventPageResponseDto } from './calendar-event.response.dto';
import { CalendarEventResponseDto } from './calendar-event.response.dto';
import {
  type GoogleCalendarAccountReadResponseDto,
  GoogleCalendarEventResponseDto,
  GoogleCalendarEventsResponseDto,
} from './google-calendar-events.response.dto';

@Injectable()
export class CalendarEventResponseMapper
  implements ResponseMapper<CalendarEventEntity, CalendarEventResponseDto>
{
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
