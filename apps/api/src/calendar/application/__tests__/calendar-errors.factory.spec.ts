import { AppError } from '@oppenheimer/backend-core';
import { describe, expect, it } from 'vitest';
import {
  calendarProblemOf,
  expectCalendarError,
} from '../../__tests__/calendar-errors.spec-support';
import { CalendarErrors } from '../../domain/calendar.errors';
import * as factory from '../calendar-errors.factory';
import { CalendarEventNotFoundError } from '../calendar-errors.factory';

/**
 * The named calendar errors are `AppError`s of their `CalendarErrors` entry and nothing
 * more: the catalog stays the one definition of each code, and a client reads the same
 * problem whichever raised it. The handler and resolver specs prove which path raises
 * which; the Google gateway and the read query still raise their codes as a plain
 * `AppError`, matched by code.
 */

const NAMED = Object.entries(factory).filter(([name]) => /^Calendar\w+Error$/.test(name));
const ENTRIES = Object.values(CalendarErrors);

describe('the named calendar errors', () => {
  it('are found, so the checks below cannot pass by matching nothing', () => {
    expect(NAMED.length).toBeGreaterThanOrEqual(7);
  });

  it.each(NAMED)('%s carries the name it is exported under', (exportName, Named) => {
    expect(Named.name).toBe(exportName);
    expect(new Named().name).toBe(exportName);
  });

  it.each(NAMED)(
    '%s raises exactly one catalog entry, with everything it is given',
    (_name, Named) => {
      const definition = ENTRIES.find((entry) => entry.code === new Named().code);
      if (!definition) throw new Error(`${new Named().code} is not a CalendarErrors entry`);
      const options = {
        detail: 'this time',
        extensions: { eventId: 'event-1' },
        cause: new Error('x'),
      };

      expectCalendarError(new Named(options), Named, definition, options);
    },
  );

  it('gives each class its own code', () => {
    const codes = NAMED.map(([, Named]) => new Named().code);
    expect(new Set(codes).size).toBe(codes.length);
  });

  it('renders the problem document a client already reads, and a plain AppError of the entry the same', () => {
    const options = { detail: 'No event with id event-1' };
    const named = new CalendarEventNotFoundError(options);
    const plain = new AppError(CalendarErrors.EVENT_NOT_FOUND, options);

    expect(calendarProblemOf(named)).toMatchObject({
      type: 'https://oppenheimer.dev/errors#calendar_001',
      title: 'Event not found',
      status: 404,
      detail: 'No event with id event-1',
      code: 'CALENDAR_001',
    });
    expect(plain).not.toBeInstanceOf(CalendarEventNotFoundError);
    expect(calendarProblemOf(plain)).toEqual(calendarProblemOf(named));
  });
});
