import { z } from 'zod';
import {
  addCalendarDays,
  calendarDaysBetween,
  calendarDaysCovered,
  mondayOf,
} from '../time/index.js';
import { dateRangeOfAtMost, zonedDateRangeFields } from './date-range.schema.js';
import { projectIdSchema } from './ids.js';

/**
 * `GET /plan/stats`: Plan's Stats, per week of a period and compared with the
 * period just before it. Weeks start on Monday in the viewer's `timeZone`, so a
 * task completed late on Sunday in Tokyo counts in Tokyo's week.
 */

/** The longest period one read covers: a year and a week. */
export const PLAN_STATS_MAX_DAYS = 371;

/** Which agents a period's tokens were measured for: the headless ones, the only ones that report them, or none. */
export const PLAN_TOKENS_MEASURED = ['headless', 'none'] as const;
export type PlanTokensMeasured = (typeof PLAN_TOKENS_MEASURED)[number];

export const planStatsQuerySchema = z
  .object({
    ...zonedDateRangeFields,
    projectId: projectIdSchema.optional(),
    /** Also answer the period of the same length just before `from`. */
    compare: z
      .enum(['true', 'false'])
      .default('true')
      .transform((value) => value === 'true'),
  })
  .superRefine(dateRangeOfAtMost(PLAN_STATS_MAX_DAYS));

export type PlanStatsQueryDto = z.infer<typeof planStatsQuerySchema>;
export type PlanStatsQueryInput = z.input<typeof planStatsQuerySchema>;

/** The period of the same length that ends the day before `from`. */
export function previousPlanStatsPeriod(from: string, to: string): { from: string; to: string } {
  return {
    from: addCalendarDays(from, -calendarDaysCovered(from, to)),
    to: addCalendarDays(from, -1),
  };
}

/** The Mondays of the weeks that touch `from`..`to`, oldest first. */
export function planStatsWeeks(from: string, to: string): string[] {
  const first = mondayOf(from);
  // Counted first: past 9999 a day no longer sorts as text, so a loop up to `to` would not end.
  const weeks = Math.floor(calendarDaysBetween(first, to) / 7) + 1;
  return Array.from({ length: weeks }, (_, index) => addCalendarDays(first, index * 7));
}
