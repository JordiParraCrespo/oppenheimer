import { calendarAxis, dayOrWeekBars, formatCalendarDay } from '@oppenheimer/frontend-web';

/** A bar of the analytics charts: its calendar label, and what the readout calls it. */
export interface CalendarBar {
  key: string;
  label: string;
  sublabel?: string;
  readoutLabel: string;
  values: Record<string, number>;
}

/**
 * Per-day series as chart bars: a bar a day up to a fortnight, a bar a week
 * past it, labelled on the calendar axis. `weekOf` names a week's bar in the
 * readout ("Week of Nov 9").
 */
export function calendarBars(
  days: readonly string[],
  series: Readonly<Record<string, readonly number[]>>,
  locale: string,
  weekOf: (date: string) => string,
): { weekly: boolean; bars: CalendarBar[] } {
  const { weekly, bars } = dayOrWeekBars(days, series);
  const axis = calendarAxis(
    bars.map((bar) => bar.start),
    locale,
  );
  return {
    weekly,
    bars: bars.map((bar, i) => {
      const date = formatCalendarDay(bar.start, locale);
      return {
        key: bar.start,
        label: axis[i]?.label ?? date,
        ...(axis[i]?.sublabel ? { sublabel: axis[i].sublabel } : {}),
        readoutLabel: weekly ? weekOf(date) : date,
        values: bar.values,
      };
    }),
  };
}
