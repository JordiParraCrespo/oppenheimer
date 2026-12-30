import { z } from 'zod';
import { calendarDaysCovered } from '../time/index.js';
import { timeZoneSchema } from './automation.schema.js';
import { calendarDateSchema } from './scalars.js';

/** The two ends of a range of days, both included. */
export const dateRangeFields = {
  from: calendarDateSchema,
  /** Included. */
  to: calendarDateSchema,
};

/** A range of the reader's days: its ends, and the zone they are days in. */
export const zonedDateRangeFields = { ...dateRangeFields, timeZone: timeZoneSchema };

/**
 * The rule for a range one read covers: in order, and at most `maxDays` long.
 * `z.object({ ...zonedDateRangeFields }).superRefine(dateRangeOfAtMost(90))`.
 */
export function dateRangeOfAtMost(maxDays: number) {
  return (range: { from: string; to: string }, ctx: z.RefinementCtx): void => {
    if (range.from > range.to) ctx.addIssue({ code: 'custom', path: ['to'] });
    if (calendarDaysCovered(range.from, range.to) > maxDays) {
      ctx.addIssue({ code: 'custom', path: ['from'] });
    }
  };
}
