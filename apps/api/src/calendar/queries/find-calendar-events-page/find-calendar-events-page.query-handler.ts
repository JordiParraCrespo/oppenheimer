import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { AppError } from '@oppenheimer/backend-core';
import { type ListPage, listPageRequestOf } from '../../../config/list-page';
import { calendarEventCursor } from '../../application/calendar-event-cursor.policy';
import { CALENDAR_EVENT_REPOSITORY } from '../../calendar.di-tokens';
import type { CalendarEventRepositoryPort } from '../../database/calendar-event.repository.port';
import { CalendarErrors } from '../../domain/calendar.errors';
import type { CalendarEventEntity } from '../../domain/calendar-event.entity';
import { isReadableRange } from '../../domain/calendar-range.policy';
import { FindCalendarEventsPageQuery } from './find-calendar-events-page.query';

/** One page of the workspace’s events in a window of days. */
@QueryHandler(FindCalendarEventsPageQuery)
export class FindCalendarEventsPageQueryHandler
  implements IQueryHandler<FindCalendarEventsPageQuery, ListPage<CalendarEventEntity>>
{
  constructor(
    @Inject(CALENDAR_EVENT_REPOSITORY) private readonly events: CalendarEventRepositoryPort,
  ) {}

  async execute({
    scope,
    range,
    page,
  }: FindCalendarEventsPageQuery): Promise<ListPage<CalendarEventEntity>> {
    if (!isReadableRange(range.from, range.to)) {
      throw new AppError(CalendarErrors.RANGE_TOO_WIDE, { detail: `${range.from} to ${range.to}` });
    }
    return this.events.findRangePage(scope, range, listPageRequestOf(page, calendarEventCursor));
  }
}
