/**
 * Past this many days, a bar chart draws a bar a week: a month of grouped
 * bars is hairlines on a phone, and a fortnight is the most that still reads.
 */
const DAILY_BARS_MAX = 14;

/** A bar of a day or of a week, and its series summed over it. */
export interface DayOrWeekBar<K extends string> {
  /** The day, or the Monday of the week. */
  start: string;
  values: Record<K, number>;
}

/** The Monday of a day's week, both as `YYYY-MM-DD`. */
function mondayOf(day: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return date.toISOString().slice(0, 10);
}

/**
 * Bars from per-day series that run alongside `days`: one a day up to a
 * fortnight, one a week past it, each week from its Monday, so the first may
 * hold fewer days. A day a series has no value for counts as none.
 */
export function dayOrWeekBars<K extends string>(
  days: readonly string[],
  series: Readonly<Record<K, readonly number[]>>,
): { weekly: boolean; bars: DayOrWeekBar<K>[] } {
  const keys = Object.keys(series) as K[];
  const weekly = days.length > DAILY_BARS_MAX;
  const bars = new Map<string, DayOrWeekBar<K>>();
  days.forEach((day, i) => {
    const start = weekly ? mondayOf(day) : day;
    let bar = bars.get(start);
    if (!bar) {
      bar = { start, values: Object.fromEntries(keys.map((key) => [key, 0])) as Record<K, number> };
      bars.set(start, bar);
    }
    for (const key of keys) bar.values[key] += series[key]?.[i] ?? 0;
  });
  return { weekly, bars: [...bars.values()] };
}
