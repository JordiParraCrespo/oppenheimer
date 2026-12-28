import { wallTimeAt, zonedWallTimeToInstant } from '@oppenheimer/shared/automations';
import { addCalendarDays } from '@oppenheimer/shared/time';

/**
 * The history chart's days (the frames' "Run history · Last 30 days"): one
 * bar per **local** day of the viewer, today last, so the day boundaries are
 * where the person sees midnight, not UTC's.
 */
export interface HistoryWindow {
  /** The local calendar days, oldest first, `YYYY-MM-DD`. */
  days: string[];
  /** Midnight of the first day, as an instant: what the query reads from. */
  since: Date;
  /** Midnight after the last day, when that day is not today: what the query reads up to. */
  until?: Date;
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function midnightOf(date: string, timezone: string): Date {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(zonedWallTimeToInstant({ year, month, day, hour: 0, minute: 0 }, timezone));
}

function dayAfter(date: string): string {
  return addCalendarDays(date, 1);
}

/**
 * Picked days' instants, `from` to `to` both included: from the first one's
 * midnight to the midnight after the last, in `timezone`. The runs list and
 * the history chart both read a picked period through this.
 */
export function pickedDayBounds(
  from: string,
  to: string,
  timezone: string,
): { since: Date; until: Date } {
  return { since: midnightOf(from, timezone), until: midnightOf(dayAfter(to), timezone) };
}

/** Picked days, `from` to `to` both included: the period the runs list shows. */
export function pickedHistoryWindow(from: string, to: string, timezone: string): HistoryWindow {
  const days: string[] = [];
  for (let date = from; date <= to; date = dayAfter(date)) days.push(date);
  return { days, ...pickedDayBounds(from, to, timezone) };
}

export function historyWindow(now: Date, days: number, timezone: string): HistoryWindow {
  const today = wallTimeAt(now.getTime(), timezone);
  const last = `${today.year}-${pad(today.month)}-${pad(today.day)}`;
  const list = Array.from({ length: days }, (_, index) => addCalendarDays(last, index + 1 - days));
  return { days: list, since: midnightOf(list[0], timezone) };
}

/** Every day of the window, with the counts the query found and zeroes for the rest. */
export function fillHistory(
  window: HistoryWindow,
  buckets: readonly { date: string; succeeded: number; failed: number }[],
): { date: string; succeeded: number; failed: number }[] {
  const byDay = new Map(buckets.map((bucket) => [bucket.date, bucket]));
  return window.days.map((date) => ({
    date,
    succeeded: byDay.get(date)?.succeeded ?? 0,
    failed: byDay.get(date)?.failed ?? 0,
  }));
}
