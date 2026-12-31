import { Duration } from './duration.js';

/**
 * Arithmetic on calendar days (`YYYY-MM-DD`) in no time zone. Each is read as
 * its UTC midnight, where every day is 24 hours long, so a clock change never
 * adds or drops one. Which day an instant falls on in a zone is asked before,
 * of `calendarDayIn`.
 */

const DAY_MS = Duration.days(1).toMilliseconds();

function midnightOf(day: string): number {
  return Date.parse(`${day}T00:00:00Z`);
}

/** One a zone: making one costs far more than using it, and a list asks for each of its rows. */
const dayFormats = new Map<string, Intl.DateTimeFormat>();

/** The day it is in `timeZone` (an IANA name) at `instant`: what a person there reads on their calendar. */
export function calendarDayIn(instant: Date | string, timeZone: string): string {
  let format = dayFormats.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    dayFormats.set(timeZone, format);
  }
  const parts = format.formatToParts(new Date(instant));
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((entry) => entry.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

/** The day `count` days after `day`; before it when `count` is negative. */
export function addCalendarDays(day: string, count: number): string {
  return new Date(midnightOf(day) + count * DAY_MS).toISOString().slice(0, 10);
}

/** Days from `from` to `to`: 1 for the next day, -1 for the one before, `NaN` for a day that is none. */
export function calendarDaysBetween(from: string, to: string): number {
  return Math.round((midnightOf(to) - midnightOf(from)) / DAY_MS);
}

/** The days from `from` to `to`, both included: 1 when they are the same day. */
export function calendarDaysCovered(from: string, to: string): number {
  return calendarDaysBetween(from, to) + 1;
}

/** A range in order, both ends included; past `maxDays`, only its last ones. */
export function lastCalendarDaysOf(
  from: string,
  to: string,
  maxDays: number,
): { from: string; to: string } {
  const [first, last] = from <= to ? [from, to] : [to, from];
  return calendarDaysCovered(first, last) > maxDays
    ? { from: addCalendarDays(last, 1 - maxDays), to: last }
    : { from: first, to: last };
}

/** The Monday of the week `day` is in. */
export function mondayOf(day: string): string {
  const weekday = (new Date(midnightOf(day)).getUTCDay() + 6) % 7;
  return addCalendarDays(day, -weekday);
}
