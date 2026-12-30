import { z } from 'zod';
import { addCalendarDays, calendarDaysBetween, mondayOf } from '../time/index.js';
import { timeZoneSchema } from './automation.schema.js';
import { uuidSchema } from './scalars.js';
import { calendarDateSchema } from './task.schema.js';

/**
 * `GET /plan/stats`: Plan's Stats, per week of a period and compared with the
 * period just before it. Weeks start on Monday in the viewer's `timeZone`, so a
 * task completed late on Sunday in Tokyo counts in Tokyo's week.
 */

/** The longest period one read covers: a year and a week. */
export const PLAN_STATS_MAX_DAYS = 371;

/** The days from `from` to `to`, both included. */
export function planStatsDays(from: string, to: string): number {
  return calendarDaysBetween(from, to) + 1;
}

export const planStatsQuerySchema = z
  .object({
    from: calendarDateSchema,
    /** Included. */
    to: calendarDateSchema,
    timeZone: timeZoneSchema,
    projectId: uuidSchema.optional(),
    /** Also answer the period of the same length just before `from`. */
    compare: z
      .enum(['true', 'false'])
      .default('true')
      .transform((value) => value === 'true'),
  })
  .refine((query) => query.from <= query.to, { path: ['to'] })
  .refine((query) => planStatsDays(query.from, query.to) <= PLAN_STATS_MAX_DAYS, {
    path: ['from'],
  });

export type PlanStatsQueryDto = z.infer<typeof planStatsQuerySchema>;
export type PlanStatsQueryInput = z.input<typeof planStatsQuerySchema>;

/** The period of the same length that ends the day before `from`. */
export function previousPlanStatsPeriod(from: string, to: string): { from: string; to: string } {
  return { from: addCalendarDays(from, -planStatsDays(from, to)), to: addCalendarDays(from, -1) };
}

/** The Mondays of the weeks that touch `from`..`to`, oldest first. */
export function planStatsWeeks(from: string, to: string): string[] {
  const first = mondayOf(from);
  // Counted first: past 9999 a day no longer sorts as text, so a loop up to `to` would not end.
  const weeks = Math.floor(calendarDaysBetween(first, to) / 7) + 1;
  return Array.from({ length: weeks }, (_, index) => addCalendarDays(first, index * 7));
}
