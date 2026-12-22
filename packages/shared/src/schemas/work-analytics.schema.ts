import { z } from 'zod';
import { timeZoneSchema } from './automation.schema.js';
import { paginationSchema } from './pagination.schema.js';
import { planStatsDays } from './plan-stats.schema.js';
import { uuidSchema } from './scalars.js';
import { calendarDateSchema } from './task.schema.js';

/**
 * `GET /plan/analytics`: Analytics' Work tab. How tasks, milestones and the
 * To do list moved over the reader's calendar days, computed on read from
 * Plan's event log.
 */

/** The longest range one read covers: the tab's longest preset. */
export const WORK_ANALYTICS_MAX_DAYS = 90;

/** The open milestones a page of the Work tab's panel lists unless it asks for another number. */
export const WORK_MILESTONES_PAGE_SIZE = 10;

/** The most open milestones one page lists. */
export const WORK_MILESTONES_MAX_LIMIT = 50;

/** The stages a task waits in before Done, in board order. */
export const WORK_STAGES = ['todo', 'doing', 'review'] as const;
export type WorkStage = (typeof WORK_STAGES)[number];

export const workAnalyticsQuerySchema = z
  .object({
    from: calendarDateSchema,
    /** Included. */
    to: calendarDateSchema,
    timeZone: timeZoneSchema,
    projectId: uuidSchema.optional(),
  })
  .refine((query) => query.from <= query.to, { path: ['to'] })
  .refine((query) => planStatsDays(query.from, query.to) <= WORK_ANALYTICS_MAX_DAYS, {
    path: ['from'],
  });

export type WorkAnalyticsQueryDto = z.infer<typeof workAnalyticsQuerySchema>;
export type WorkAnalyticsQueryInput = z.input<typeof workAnalyticsQuerySchema>;

/**
 * `GET /plan/analytics/milestones`: one page of the open milestones, late ones
 * first, then by target date, over the same range, zone and project as the tab.
 */
export const workMilestonesQuerySchema = paginationSchema
  .extend({
    from: calendarDateSchema,
    /** Included: the day a milestone's pace is read back from. */
    to: calendarDateSchema,
    timeZone: timeZoneSchema,
    projectId: uuidSchema.optional(),
    limit: z.coerce
      .number<number>()
      .int()
      .min(1)
      .max(WORK_MILESTONES_MAX_LIMIT)
      .default(WORK_MILESTONES_PAGE_SIZE),
  })
  .refine((query) => query.from <= query.to, { path: ['to'] })
  .refine((query) => planStatsDays(query.from, query.to) <= WORK_ANALYTICS_MAX_DAYS, {
    path: ['from'],
  });

export type WorkMilestonesQueryDto = z.infer<typeof workMilestonesQuerySchema>;
export type WorkMilestonesQueryInput = z.input<typeof workMilestonesQuerySchema>;
