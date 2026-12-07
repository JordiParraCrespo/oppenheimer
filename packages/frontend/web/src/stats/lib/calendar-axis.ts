/** A bar's x label and, under it, the month's name. */
export interface AxisLabel {
  label: string;
  sublabel?: string;
}

/**
 * The x labels of day or week bars, as the GitHub tab draws them: the day of
 * the month, with the month's name under the first bar that falls in it. A
 * label of a digit or two keeps the chart's thinned axis from overlapping at
 * a phone's width, where "Nov 10" beside "Nov 12" does not fit.
 */
export function calendarAxis(starts: readonly string[], locale: string): AxisLabel[] {
  return starts.map((start, index) => {
    const date = new Date(`${start}T00:00:00Z`);
    const before = index === 0 ? null : new Date(`${starts[index - 1]}T00:00:00Z`);
    const startsMonth = before === null || before.getUTCMonth() !== date.getUTCMonth();
    return {
      label: String(date.getUTCDate()),
      sublabel: startsMonth
        ? date.toLocaleString(locale, { month: 'short', timeZone: 'UTC' })
        : undefined,
    };
  });
}
