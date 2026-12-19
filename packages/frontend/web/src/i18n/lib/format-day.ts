import { dateFormatter } from './format-date';

/**
 * A calendar day (`YYYY-MM-DD`) has no timezone: it is formatted as the UTC
 * midnight it is, in UTC, so no reader's offset moves it to the day before.
 */
function utcMidnight(iso: string): Date {
  return new Date(`${iso}T00:00:00Z`);
}

const STYLES = {
  /** "Oct 7" */
  short: { month: 'short', day: 'numeric', timeZone: 'UTC' },
  /** "Oct 7, 2027", for a day outside this year. */
  shortWithYear: { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' },
  /** "Tue, Oct 6" */
  long: { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' },
  /** "Tue, Oct 6, 2027", for a day outside this year. */
  longWithYear: {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  },
} as const satisfies Record<string, Intl.DateTimeFormatOptions>;

/** A due date, a target, an event's day, in the reader's language. */
export function formatCalendarDay(
  iso: string,
  locale: string,
  style: keyof typeof STYLES = 'short',
): string {
  return dateFormatter(locale, STYLES[style]).format(utcMidnight(iso));
}

/** "October 2026", for a `YYYY-MM`. */
export function formatCalendarMonth(month: string, locale: string): string {
  return dateFormatter(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    utcMidnight(`${month}-01`),
  );
}

/** "Dec", the short name of the month a calendar day is in. */
export function formatMonthName(iso: string, locale: string): string {
  return dateFormatter(locale, { month: 'short', timeZone: 'UTC' }).format(utcMidnight(iso));
}

/** "1 PM" or "13", a clock hour (0 to 23) as the reader's locale writes one. */
export function formatClockHour(hour: number, locale: string): string {
  return dateFormatter(locale, { hour: 'numeric', timeZone: 'UTC' }).format(
    new Date(Date.UTC(2000, 0, 1, hour)),
  );
}
