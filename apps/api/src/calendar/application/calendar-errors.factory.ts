import { namedCatalogErrors } from '@oppenheimer/backend-core';
import { CalendarErrors } from '../domain/calendar.errors';

const { classes } = namedCatalogErrors('Calendar', CalendarErrors);

/**
 * The named classes of the `CalendarErrors` entries this module raises, each an
 * `AppError` of its entry and nothing more. Outside this module the same codes are a
 * plain `AppError`, so code that handles a failure it did not raise compares `error.code`.
 */
export const CalendarEventNotFoundError = classes.EVENT_NOT_FOUND;
export const CalendarInvalidTimesError = classes.INVALID_TIMES;
export const CalendarGoogleNotConfiguredError = classes.GOOGLE_NOT_CONFIGURED;
export const CalendarGoogleNotConnectedError = classes.GOOGLE_NOT_CONNECTED;
export const CalendarGoogleStateRejectedError = classes.GOOGLE_STATE_REJECTED;
export const CalendarGoogleGrantRefusedError = classes.GOOGLE_GRANT_REFUSED;
export const CalendarGoogleAccountLimitReachedError = classes.GOOGLE_ACCOUNT_LIMIT_REACHED;
export const CalendarRangeTooWideError = classes.RANGE_TOO_WIDE;
export const CalendarGoogleRateLimitedError = classes.GOOGLE_RATE_LIMITED;
