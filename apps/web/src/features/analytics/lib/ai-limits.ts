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

function twelveHour(locale: string): boolean {
  const cycle = dateFormatter(locale, { hour: 'numeric' }).resolvedOptions().hourCycle;
  return cycle === 'h11' || cycle === 'h12';
}
