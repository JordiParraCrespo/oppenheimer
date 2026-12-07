import { z } from 'zod';
import { timeZoneSchema } from './automation.schema.js';
import { planStatsDays } from './plan-stats.schema.js';
import { calendarDateSchema } from './task.schema.js';

/**
 * `GET /analytics`: a person's time, the agents' tokens and their cost, the
 * plan's share, models and tools, by day in the viewer's `timeZone`.
 */

/** The longest range one read covers. */
export const ANALYTICS_MAX_DAYS = 366;

/** The most sessions one answer lists; the rest are in the totals. */
export const ANALYTICS_MAX_SESSIONS = 500;

export const analyticsQuerySchema = z
  .object({
    from: calendarDateSchema,
    /** Included. */
    to: calendarDateSchema,
    timeZone: timeZoneSchema,
    projectId: z.string().uuid().optional(),
    /** Also answer the totals of the range of the same length just before `from`. */
    compare: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
  })
  .refine((query) => query.from <= query.to, { path: ['to'] })
  .refine((query) => planStatsDays(query.from, query.to) <= ANALYTICS_MAX_DAYS, {
    path: ['from'],
  });

export type AnalyticsQueryDto = z.infer<typeof analyticsQuerySchema>;
export type AnalyticsQueryInput = z.input<typeof analyticsQuerySchema>;

/**
 * `GET /analytics/tools`: the tools the agents and the bots called over a
 * range, by day, against the range of the same length before it.
 */
export const analyticsToolsQuerySchema = z
  .object({
    from: calendarDateSchema,
    /** Included. */
    to: calendarDateSchema,
    timeZone: timeZoneSchema,
    projectId: z.string().uuid().optional(),
  })
  .refine((query) => query.from <= query.to, { path: ['to'] })
  .refine((query) => planStatsDays(query.from, query.to) <= ANALYTICS_MAX_DAYS, {
    path: ['from'],
  });

export type AnalyticsToolsQueryDto = z.infer<typeof analyticsToolsQuerySchema>;

/**
 * `GET /analytics/limits`: the plan's windows over a range. A window is an
 * account's, never a project's, so it takes no project.
 */
export const analyticsLimitsQuerySchema = z
  .object({
    from: calendarDateSchema,
    /** Included. */
    to: calendarDateSchema,
    timeZone: timeZoneSchema,
  })
  .refine((query) => query.from <= query.to, { path: ['to'] })
  .refine((query) => planStatsDays(query.from, query.to) <= ANALYTICS_MAX_DAYS, {
    path: ['from'],
  });

export type AnalyticsLimitsQueryDto = z.infer<typeof analyticsLimitsQuerySchema>;

/** Where AI spend comes from: the agents in sessions, or the bots. */
export const ANALYTICS_SOURCES = ['sessions', 'bots'] as const;
export type AnalyticsSource = (typeof ANALYTICS_SOURCES)[number];

/** The longest range the Sessions tab reads: each session's log is walked on read. */
export const SESSION_ANALYTICS_MAX_DAYS = 90;

/**
 * `GET /analytics/sessions`: what the sessions did over a range of the
 * reader's days, the agents' working and waiting time read from their logs.
 */
export const sessionAnalyticsQuerySchema = z
  .object({
    from: calendarDateSchema,
    /** Included. */
    to: calendarDateSchema,
    timeZone: timeZoneSchema,
    projectId: z.string().uuid().optional(),
  })
  .refine((query) => query.from <= query.to, { path: ['to'] })
  .refine((query) => planStatsDays(query.from, query.to) <= SESSION_ANALYTICS_MAX_DAYS, {
    path: ['from'],
  });

export type SessionAnalyticsQueryDto = z.infer<typeof sessionAnalyticsQuerySchema>;

const DAY_MS = 86_400_000;

/** Every day from `from` to `to`, both included, `YYYY-MM-DD`. */
export function analyticsDays(from: string, to: string): string[] {
  const start = Date.parse(`${from}T00:00:00Z`);
  return Array.from({ length: planStatsDays(from, to) }, (_, i) =>
    new Date(start + i * DAY_MS).toISOString().slice(0, 10),
  );
}

/** An MCP tool's server, from the `mcp__server__tool` name agents give it; null for any other tool. */
export function mcpServerOf(tool: string): string | null {
  const match = /^mcp__(.+?)__./.exec(tool);
  return match?.[1] ?? null;
}
