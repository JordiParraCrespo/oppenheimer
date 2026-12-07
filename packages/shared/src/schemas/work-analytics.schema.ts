import { z } from 'zod';
import { timeZoneSchema } from './automation.schema.js';
import { planStatsDays } from './plan-stats.schema.js';
import { calendarDateSchema } from './task.schema.js';

/**
 * `GET /plan/analytics`: Analytics' Work tab. How tasks, milestones and the
 * To do list moved over the reader's calendar days, computed on read from
 * Plan's event log.
 */

/** The longest range one read covers: the tab's longest preset. */
export const WORK_ANALYTICS_MAX_DAYS = 90;

/** The most tasks one read follows through the log; past it the answer says it is capped. */
export const WORK_ANALYTICS_MAX_TASKS = 2_000;

/** The most open milestones one read lists, late ones first. */
export const WORK_ANALYTICS_MAX_MILESTONES = 20;

/** The stages a task waits in before Done, in board order. */
export const WORK_STAGES = ['todo', 'doing', 'review'] as const;
export type WorkStage = (typeof WORK_STAGES)[number];

export const workAnalyticsQuerySchema = z
  .object({
    from: calendarDateSchema,
    /** Included. */
    to: calendarDateSchema,
    timeZone: timeZoneSchema,
    projectId: z.string().uuid().optional(),
  })
  .refine((query) => query.from <= query.to, { path: ['to'] })
  .refine((query) => planStatsDays(query.from, query.to) <= WORK_ANALYTICS_MAX_DAYS, {
    path: ['from'],
  });

export type WorkAnalyticsQueryDto = z.infer<typeof workAnalyticsQuerySchema>;
export type WorkAnalyticsQueryInput = z.input<typeof workAnalyticsQuerySchema>;
