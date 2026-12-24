import type { WorkAnalytics, WorkTodoDay } from '@oppenheimer/frontend-consumer';
import { addDays, type DayOrWeekBar, dayOrWeekBars, searchPage } from '@oppenheimer/frontend-web';
import { z } from 'zod';

/** The Work tab's own address: the page of its open milestones. */
export const workAnalyticsSearchSchema = z.object({
  page: searchPage,
});

/** Analytics' shared ranges: how many days each counts, and how many days before today it ends. */
const RANGE_SPAN = {
  today: { days: 1, endsAgo: 0 },
  yesterday: { days: 1, endsAgo: 1 },
  d7: { days: 7, endsAgo: 0 },
  d30: { days: 30, endsAgo: 0 },
  d90: { days: 90, endsAgo: 0 },
} as const;
export type WorkRange = keyof typeof RANGE_SPAN;

/** A range's days, both ends included, counted back from `today`. */
export function workDaysOf(range: WorkRange, today: string): { from: string; to: string } {
  const { days, endsAgo } = RANGE_SPAN[range];
  const to = addDays(today, -endsAgo);
  return { from: addDays(to, -(days - 1)), to };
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
    data.openMilestones === 0 &&
    data.projects.length === 0 &&
    data.todo.every((day) => !day.planned)
  );
}
