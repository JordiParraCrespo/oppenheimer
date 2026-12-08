import type { WorkAnalytics, WorkTodoDay } from '@oppenheimer/frontend-consumer';
import { addDays } from '@oppenheimer/frontend-web';

/** Analytics' shared ranges, in days ending today. */
const RANGE_DAYS = { today: 1, d7: 7, d30: 30, d90: 90 } as const;
export type WorkRange = keyof typeof RANGE_DAYS;

/** The tiles, in the order the tab draws them. */
export const WORK_TILES = [
  'completed',
  'created',
  'cycleTime',
  'reopened',
  'blockedNow',
  'onTime',
  'doneByAgents',
  'costPerCompleted',
] as const;

/**
 * Past this many days, throughput draws a bar a week: a month of groups of
 * three is hairlines on a phone, and a fortnight is the most that still reads.
 */
const DAILY_BARS_MAX = 14;

/** A range's days, both ends included, ending on `today`. */
export function workDaysOf(range: WorkRange, today: string): { from: string; to: string } {
  return { from: addDays(today, -(RANGE_DAYS[range] - 1)), to: today };
}

/** The Monday of a day's week. */
function mondayOf(day: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  return addDays(day, -((date.getUTCDay() + 6) % 7));
}

export interface WorkBar {
  /** The day, or the Monday of the week. */
  start: string;
  values: { created: number; byYou: number; byAgents: number };
}

/** Throughput's bars: one a day up to a fortnight, one a week past it. */
export function throughputBars(data: WorkAnalytics): { weekly: boolean; bars: WorkBar[] } {
  const weekly = data.days.length > DAILY_BARS_MAX;
  const bars = new Map<string, WorkBar>();
  data.days.forEach((day, i) => {
    const start = weekly ? mondayOf(day) : day;
    const bar = bars.get(start) ?? { start, values: { created: 0, byYou: 0, byAgents: 0 } };
    bar.values.created += data.createdByDay[i] ?? 0;
    bar.values.byYou += data.completedByPersonByDay[i] ?? 0;
    bar.values.byAgents += data.completedByAgentByDay[i] ?? 0;
    bars.set(start, bar);
  });
  return { weekly, bars: [...bars.values()] };
}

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

/** The To do days that were measured; the ones before the log began are not drawn as none. */
export function measuredTodo(data: WorkAnalytics): WorkTodoDay[] {
  return data.todo.filter((day) => day.planned !== null);
}

/** A part of a whole, in whole percent. */
export function shareOf(part: number, whole: number): number {
  return whole > 0 ? Math.round((part / whole) * 100) : 0;
}

/** Nothing moved, nothing waits and nothing is planned: the tab has nothing to draw. */
export function isWorkEmpty(data: WorkAnalytics): boolean {
  const { tiles } = data;
  return (
    tiles.completed + tiles.created + tiles.reopened + tiles.blockedNow === 0 &&
    data.milestones.length === 0 &&
    data.projects.length === 0 &&
    data.todo.every((day) => !day.planned)
  );
}
