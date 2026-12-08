import type { PullRequestAnalyticsRange } from '@oppenheimer/shared';

const DAY_MS = 86_400_000;

/**
 * The most closed pull requests one Analytics read takes in full, newest
 * first: what keeps a page view's cost bounded by the window rather than by
 * the installation. Past it the answer says it is not complete.
 */
export const CLOSED_CEILING = 150;
const RANGE_DAYS: Record<PullRequestAnalyticsRange, number> = {
  today: 1,
  week: 7,
  month: 30,
  quarter: 90,
};

/** The period on screen and the one before it, both ending on `now`'s side. */
export interface AnalyticsWindow {
  days: number;
  from: Date;
  to: Date;
  previousFrom: Date;
  /**
   * Set for `today` only: the reader's local date the window is, and the one
   * bar it is drawn as. Every pull request in the period goes in that bar, so
   * the bar and the figure above it are the same count.
   */
  localDay?: string;
}

/**
 * A week, a month and a quarter are the last 7, 30 or 90 days up to now.
 * Today is the reader's calendar day, as the AI tab reads it: from midnight
 * in `timeZone` to now, against the whole day before, so a pull request
 * merged at 20:00 in Los Angeles is today's there and not tomorrow's in UTC.
 */
export function analyticsWindow(
  range: PullRequestAnalyticsRange,
  now: Date,
  timeZone = 'UTC',
): AnalyticsWindow {
  const days = RANGE_DAYS[range];
  const to = now;
  if (range === 'today') {
    const localDay = localDateOf(now, timeZone);
    return {
      days,
      from: startOfLocalDay(localDay, timeZone),
      to,
      previousFrom: startOfLocalDay(addDays(localDay, -1), timeZone),
      localDay,
    };
  }
  const from = new Date(to.getTime() - days * DAY_MS);
  return { days, from, to, previousFrom: new Date(from.getTime() - days * DAY_MS) };
}

/** A moment's calendar date in `timeZone`, as `YYYY-MM-DD`. */
export function localDateOf(at: Date, timeZone: string): string {
  const { year, month, day } = zonedParts(at, timeZone);
  return `${year}-${pad(month)}-${pad(day)}`;
}

/**
 * The instant a local date begins in `timeZone`. Guess the UTC midnight, take
 * the zone's offset there, then once more at the corrected instant: the second
 * read is what keeps a day that changes its offset (DST) right. Where the
 * clocks jump forward at midnight (Santiago in September), midnight does not
 * exist and the second read lands on the evening before; the day then begins
 * at its first instant, which the first read found.
 */
export function startOfLocalDay(day: string, timeZone: string): Date {
  const guess = Date.parse(`${day}T00:00:00Z`);
  const first = guess - offsetOf(new Date(guess), timeZone);
  const second = new Date(guess - offsetOf(new Date(first), timeZone));
  return localDateOf(second, timeZone) === day ? second : new Date(first);
}

/** How far `timeZone`'s wall clock is ahead of UTC at `at`, in milliseconds. */
function offsetOf(at: Date, timeZone: string): number {
  const p = zonedParts(at, timeZone);
  const wall = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return wall - Math.floor(at.getTime() / 1000) * 1000;
}

function zonedParts(at: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(at);
  const read = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value);
  return {
    year: read('year'),
    month: read('month'),
    day: read('day'),
    hour: read('hour'),
    minute: read('minute'),
    second: read('second'),
  };
}

function addDays(day: string, count: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + count * DAY_MS).toISOString().slice(0, 10);
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

export type Period = 'current' | 'previous' | null;

export function periodOf(at: Date | string | null, window: AnalyticsWindow): Period {
  if (at === null) return null;
  const time = new Date(at).getTime();
  if (time >= window.from.getTime() && time <= window.to.getTime()) return 'current';
  if (time >= window.previousFrom.getTime() && time < window.from.getTime()) return 'previous';
  return null;
}

/** The median, the measure the area reports instead of the mean: one stuck PR must not move it. */
export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? (sorted[middle] as number)
    : ((sorted[middle - 1] as number) + (sorted[middle] as number)) / 2;
}

export function hoursBetween(from: Date | string, to: Date | string): number {
  return (new Date(to).getTime() - new Date(from).getTime()) / 3_600_000;
}

/** Each day of the window as `YYYY-MM-DD` in UTC, oldest first; today's one local day. */
export function daysOf(window: AnalyticsWindow): string[] {
  if (window.localDay) return [window.localDay];
  return Array.from({ length: window.days }, (_, index) =>
    new Date(window.from.getTime() + (index + 1) * DAY_MS).toISOString().slice(0, 10),
  );
}

/**
 * What one bar of the chart covers. A quarter is drawn by the week: thirteen
 * bars, "Week of Aug 3", because ninety bars say less than thirteen, and a
 * day's count over a quarter is noise either way. A week and a month are drawn by the day.
 */
export type AnalyticsBucket = 'day' | 'week';

export function bucketOf(range: PullRequestAnalyticsRange): AnalyticsBucket {
  return range === 'quarter' ? 'week' : 'day';
}

/**
 * The first day of each bar, oldest first. By the day that is every day in the
 * window; by the week it is each Monday, the last one being the week the
 * window ends in, so the newest bar is the one still filling.
 */
export function barsOf(window: AnalyticsWindow, bucket: AnalyticsBucket): string[] {
  const days = daysOf(window);
  if (bucket === 'day') return days;
  const mondays = new Map<string, true>();
  for (const day of days) mondays.set(mondayOf(day), true);
  return [...mondays.keys()];
}

/**
 * The bar a moment in the period goes in: its UTC day, the Monday of that
 * over a quarter, and today's one local day for `today`, which every moment in
 * the period belongs to.
 */
export function barOf(at: string, window: AnalyticsWindow, bucket: AnalyticsBucket): string {
  if (window.localDay) return window.localDay;
  return bucket === 'week' ? mondayOf(at.slice(0, 10)) : at.slice(0, 10);
}

/** The Monday of a day's week, as `YYYY-MM-DD`. Weeks start on Monday, as the artboard labels them. */
export function mondayOf(day: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  const weekday = (date.getUTCDay() + 6) % 7;
  return new Date(date.getTime() - weekday * DAY_MS).toISOString().slice(0, 10);
}
