import type { AccessScope } from '@oppenheimer/backend-authz';
import { None, Some } from 'oxide.ts';
import { describe, expect, it } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import {
  calendarRejectionOf,
  expectCalendarError,
} from '../../../__tests__/calendar-errors.spec-support';
import { calendarEventRepositoryFake } from '../../../__tests__/calendar-ports.spec-support';
import { CalendarEventNotFoundError } from '../../../application/calendar-errors.factory';
import { CalendarErrors } from '../../../domain/calendar.errors';
import { CalendarEventEntity } from '../../../domain/calendar-event.entity';
import { DeleteCalendarEventCommand } from '../delete-calendar-event.command';
import { DeleteCalendarEventCommandHandler } from '../delete-calendar-event.command-handler';

/**
 * Deleting reads the event through the caller's scope, so one in another workspace, or
 * none, is `CALENDAR_001` and nothing is deleted. The scoping is the repository's
 * (`calendar.integration.spec.ts`).
 */

const scope: AccessScope = {
  userId: testId('user-1'),
  organizationId: testId('org-acme'),
  teamIds: [],
  grants: new Map(),
  bypass: false,
};

const lunch = () =>
  CalendarEventEntity.createNew({
    organizationId: testId('org-acme'),
    title: 'Lunch',
    notes: '',
    date: '2026-12-21',
    allDay: false,
    startTime: '12:00',
    endTime: '13:00',
    busy: true,
    createdByUserId: testId('user-1'),
  });

describe('DeleteCalendarEventCommandHandler', () => {
  it('deletes the event the scope can see and answers its id', async () => {
    const event = lunch();
    const events = calendarEventRepositoryFake({
      findOneById: async () => Some(event),
      delete: async () => undefined,
    });

    await expect(
      new DeleteCalendarEventCommandHandler(events).execute(
        new DeleteCalendarEventCommand({ scope, eventId: event.id }),
      ),
    ).resolves.toBe(event.id);
    expect(events.delete).toHaveBeenCalledWith(event);
  });

  it('refuses an event the scope does not reach with CALENDAR_001, deleting nothing', async () => {
    const events = calendarEventRepositoryFake({ findOneById: async () => None });

    const error = await calendarRejectionOf(
      new DeleteCalendarEventCommandHandler(events).execute(
        new DeleteCalendarEventCommand({ scope, eventId: 'event-9' }),
      ),
    );

    expect(error).toMatchObject({ code: 'CALENDAR_001' });
    expectCalendarError(error, CalendarEventNotFoundError, CalendarErrors.EVENT_NOT_FOUND, {
      detail: 'No event with id event-9',
    });
    expect(events.findOneById).toHaveBeenCalledWith(scope, 'event-9');
  });
});
