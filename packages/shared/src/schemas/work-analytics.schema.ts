import { z } from 'zod';
import { dateRangeOfAtMost, zonedDateRangeFields } from './date-range.schema.js';
import { projectIdSchema } from './ids.js';
import { paginationSchema } from './pagination.schema.js';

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

/** Why the tasks completed have no cost: there were none, nothing measured them, or no price is known. */
export const WORK_NO_COST_REASONS = ['none_completed', 'not_measured', 'no_price'] as const;
export type WorkNoCostReason = (typeof WORK_NO_COST_REASONS)[number];

export const workAnalyticsQuerySchema = z
  .object({
    ...zonedDateRangeFields,
    projectId: projectIdSchema.optional(),
  })
  .superRefine(dateRangeOfAtMost(WORK_ANALYTICS_MAX_DAYS));

export type WorkAnalyticsQueryDto = z.infer<typeof workAnalyticsQuerySchema>;
export type WorkAnalyticsQueryInput = z.input<typeof workAnalyticsQuerySchema>;

/**
 * `GET /plan/analytics/milestones`: one page of the open milestones, late ones
 * first, then by target date, over the same range, zone and project as the tab.
 * A milestone's pace is read back from `to`.
 */
export const workMilestonesQuerySchema = paginationSchema
  .extend({
    ...zonedDateRangeFields,
    projectId: projectIdSchema.optional(),
    limit: z.coerce
      .number<number>()
      .int()
      .min(1)
      .max(WORK_MILESTONES_MAX_LIMIT)
      .default(WORK_MILESTONES_PAGE_SIZE),
  })
  .superRefine(dateRangeOfAtMost(WORK_ANALYTICS_MAX_DAYS));

export type WorkMilestonesQueryDto = z.infer<typeof workMilestonesQuerySchema>;
export type WorkMilestonesQueryInput = z.input<typeof workMilestonesQuerySchema>;
