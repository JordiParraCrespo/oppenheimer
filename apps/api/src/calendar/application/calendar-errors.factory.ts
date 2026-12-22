import { namedErrorClass } from '@oppenheimer/backend-core';
import { CalendarErrors } from '../domain/calendar.errors';

const calendarErrorClass = (key: keyof typeof CalendarErrors) =>
  namedErrorClass('Calendar', key, CalendarErrors[key]);

/**
 * The named classes of the `CalendarErrors` entries this module raises, each an
 * `AppError` of its entry and nothing more. Google's rate limiter raises
 * `CALENDAR_010` as a plain `AppError`, so code that handles a calendar failure
 * compares `error.code`.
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
export const CalendarRangeTooWideError = calendarErrorClass('RANGE_TOO_WIDE');
