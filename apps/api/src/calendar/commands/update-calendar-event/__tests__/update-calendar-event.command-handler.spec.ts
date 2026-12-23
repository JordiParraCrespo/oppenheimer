import type { AccessScope } from '@oppenheimer/backend-authz';
import { None, Some } from 'oxide.ts';
import { describe, expect, it } from 'vitest';
import {
  calendarRejectionOf,
  expectCalendarError,
} from '../../../__tests__/calendar-errors.spec-support';
import { calendarEventRepositoryFake } from '../../../__tests__/calendar-ports.spec-support';
import {
  CalendarEventNotFoundError,
  CalendarInvalidTimesError,
} from '../../../application/calendar-errors.factory';
import { CalendarErrors } from '../../../domain/calendar.errors';
import { CalendarEventEntity } from '../../../domain/calendar-event.entity';
import { UpdateCalendarEventCommand } from '../update-calendar-event.command';
import { UpdateCalendarEventCommandHandler } from '../update-calendar-event.command-handler';

/**
 * An edit reads the event through the caller's scope (`CALENDAR_001` otherwise) and
 * judges the times it would end with, the event's own filling what the edit leaves
 * out, before the aggregate's guard (`CALENDAR_009`). Which times fit is
 * `calendar-range.policy`'s.
 */

const scope: AccessScope = {
  userId: 'user-1',
  organizationId: 'org-acme',
  teamIds: [],
  grants: new Map(),
  bypass: false,
};

const lunch = () =>
  CalendarEventEntity.createNew({
    organizationId: 'org-acme',
    title: 'Lunch',
    notes: '',
    date: '2026-12-21',
    allDay: false,
    startTime: '12:00',
    endTime: '13:00',
    busy: true,
    createdByUserId: 'user-1',
  });

function build(found: CalendarEventEntity | null) {
  const events = calendarEventRepositoryFake({
    findOneById: async () => (found ? Some(found) : None),
    save: async () => undefined,
  });
  const update = (eventId: string, changes: UpdateCalendarEventCommand['changes']) =>
    new UpdateCalendarEventCommandHandler(events).execute(
      new UpdateCalendarEventCommand({ scope, eventId, changes }),
    );
  return { events, update };
}

describe('UpdateCalendarEventCommandHandler', () => {
  it('moves the event to another day and saves it', async () => {
    const event = lunch();
    const { events, update } = build(event);

    await expect(update(event.id, { date: '2026-12-22' })).resolves.toBe(event.id);
    expect(event.date).toBe('2026-12-22');
    expect(events.save).toHaveBeenCalledWith(event);
  });

  it('refuses an event the scope does not reach with CALENDAR_001, saving nothing', async () => {
    const { events, update } = build(null);

    const error = await calendarRejectionOf(update('event-9', { title: 'Brunch' }));

    expect(error).toMatchObject({ code: 'CALENDAR_001' });
    expectCalendarError(error, CalendarEventNotFoundError, CalendarErrors.EVENT_NOT_FOUND, {
      detail: 'No event with id event-9',
    });
    expect(events.save).not.toHaveBeenCalled();
  });

  it('refuses an end before the event’s own start with CALENDAR_009, saving nothing', async () => {
    const event = lunch();
    const { events, update } = build(event);

    const error = await calendarRejectionOf(update(event.id, { endTime: '11:00' }));

    expect(error).toMatchObject({ code: 'CALENDAR_009' });
    expectCalendarError(error, CalendarInvalidTimesError, CalendarErrors.INVALID_TIMES, {
      detail: 'An event is all day, or ends after it starts on its day',
    });
    expect(events.save).not.toHaveBeenCalled();
    expect(event.endTime).toBe('13:00');
  });
});
