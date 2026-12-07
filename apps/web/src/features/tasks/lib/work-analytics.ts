import type { WorkAnalytics, WorkTodoDay } from '@oppenheimer/frontend-consumer';
import { addDays, type DayOrWeekBar, dayOrWeekBars } from '@oppenheimer/frontend-web';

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

/** A range's days, both ends included, ending on `today`. */
export function workDaysOf(range: WorkRange, today: string): { from: string; to: string } {
  return { from: addDays(today, -(RANGE_DAYS[range] - 1)), to: today };
}

export type WorkBar = DayOrWeekBar<'created' | 'byYou' | 'byAgents'>;

/** Throughput's bars: one a day up to a fortnight, one a week past it. */
export function throughputBars(data: WorkAnalytics): { weekly: boolean; bars: WorkBar[] } {
  return dayOrWeekBars(data.days, {
    created: data.createdByDay,
    byYou: data.completedByPersonByDay,
    byAgents: data.completedByAgentByDay,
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
