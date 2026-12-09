import { dateFormatter } from '@oppenheimer/frontend-web';

/**
 * An instant on the Limits page, short enough for a tile's figure: "Dec 8,
 * 4 PM", the minutes only when they are not on the hour, the year only when
 * it is not `thisYear`. In the reader's zone, as every reading is. A 24-hour
 * clock keeps its minutes ("8 dic, 16:00"): a bare "16" does not read as an hour.
 */
export function formatInstant(ms: number, locale: string, thisYear: number): string {
  const date = new Date(ms);
  const minutes = date.getMinutes() !== 0 || !twelveHour(locale);
  return dateFormatter(locale, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    ...(minutes ? { minute: '2-digit' } : {}),
    ...(date.getFullYear() === thisYear ? {} : { year: 'numeric' }),
  }).format(date);
}

/**
 * A plan window chart's axis end or a point's label, as short as the other
 * charts': the day ("Nov 8"), or the hour ("4 PM", "16:00") on a range of
 * one day, where every point is the same day.
 */
export function formatAxisInstant(ms: number, locale: string, oneDay: boolean): string {
  return dateFormatter(
    locale,
    oneDay
      ? { hour: 'numeric', ...(twelveHour(locale) ? {} : { minute: '2-digit' }) }
      : { month: 'short', day: 'numeric' },
  ).format(new Date(ms));
}

function twelveHour(locale: string): boolean {
  const cycle = dateFormatter(locale, { hour: 'numeric' }).resolvedOptions().hourCycle;
  return cycle === 'h11' || cycle === 'h12';
}
