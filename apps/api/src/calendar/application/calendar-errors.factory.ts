import { namedErrorClass } from '@oppenheimer/backend-core';
import { CalendarErrors } from '../domain/calendar.errors';

const calendarErrorClass = (key: keyof typeof CalendarErrors) =>
  namedErrorClass('Calendar', key, CalendarErrors[key]);

/**
 * The named classes of the `CalendarErrors` entries the calendar's commands and its
 * connect state raise. Each is an `AppError` of its entry and nothing more, so its
 * problem document is the one a plain `AppError` of the entry renders.
 *
 * The Google gateway and the read queries still raise their codes as a plain
 * `AppError`, some of these entries among them (a query's `CALENDAR_001` and
 * `CALENDAR_004`), so code that handles a calendar failure compares `error.code` with
 * the catalog entry's code, which stays the discriminator.
 */
export const CalendarEventNotFoundError = calendarErrorClass('EVENT_NOT_FOUND');
export const CalendarInvalidTimesError = calendarErrorClass('INVALID_TIMES');
export const CalendarGoogleNotConfiguredError = calendarErrorClass('GOOGLE_NOT_CONFIGURED');
export const CalendarGoogleNotConnectedError = calendarErrorClass('GOOGLE_NOT_CONNECTED');
export const CalendarGoogleStateRejectedError = calendarErrorClass('GOOGLE_STATE_REJECTED');
export const CalendarGoogleGrantRefusedError = calendarErrorClass('GOOGLE_GRANT_REFUSED');
export const CalendarGoogleAccountLimitReachedError = calendarErrorClass(
  'GOOGLE_ACCOUNT_LIMIT_REACHED',
);
