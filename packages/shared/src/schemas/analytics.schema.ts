import { z } from 'zod';
import type { PlanLimitWindow } from '../protocol/usage-report.js';
import { addCalendarDays } from '../time/index.js';
import { timeZoneSchema } from './automation.schema.js';
import { paginationSchema } from './pagination.schema.js';
import { planStatsDays } from './plan-stats.schema.js';
import { uuidSchema } from './scalars.js';
import { calendarDateSchema } from './task.schema.js';

/**
 * `GET /analytics`: a person's time, the agents' tokens and their cost, the
 * plan's share, models and tools, by day in the viewer's `timeZone`.
 */

/** The longest range one read covers. */
export const ANALYTICS_MAX_DAYS = 366;

export const analyticsQuerySchema = z
  .object({
    from: calendarDateSchema,
    /** Included. */
    to: calendarDateSchema,
    timeZone: timeZoneSchema,
    projectId: uuidSchema.optional(),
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

/** What a breakdown's rows are: one per session, per task or per project. */
export const ANALYTICS_BREAKDOWN_GROUPS = ['sessions', 'tasks', 'projects'] as const;
export type AnalyticsBreakdownGroup = (typeof ANALYTICS_BREAKDOWN_GROUPS)[number];

/**
 * `GET /analytics/breakdown`: one page of where a range went, by session,
 * task or project, most attended first.
 */
export const analyticsBreakdownQuerySchema = paginationSchema
  .extend({
    from: calendarDateSchema,
    /** Included. */
    to: calendarDateSchema,
    timeZone: timeZoneSchema,
    projectId: uuidSchema.optional(),
    group: z.enum(ANALYTICS_BREAKDOWN_GROUPS),
  })
  .refine((query) => query.from <= query.to, { path: ['to'] })
  .refine((query) => planStatsDays(query.from, query.to) <= ANALYTICS_MAX_DAYS, {
    path: ['from'],
  });

export type AnalyticsBreakdownQueryDto = z.infer<typeof analyticsBreakdownQuerySchema>;
export type AnalyticsBreakdownQueryInput = z.input<typeof analyticsBreakdownQuerySchema>;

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
    projectId: uuidSchema.optional(),
  })
  .refine((query) => query.from <= query.to, { path: ['to'] })
  .refine((query) => planStatsDays(query.from, query.to) <= ANALYTICS_MAX_DAYS, {
    path: ['from'],
  });

export type AnalyticsToolsQueryDto = z.infer<typeof analyticsToolsQuerySchema>;

/**
 * The fewest reported calls a tool needs before its failure rate is ranked on
 * the Tools page: one failed call of two is noise.
 */
export const TOOL_FAILURE_RATE_MIN_CALLS = 5;

/** How many rows each of the Tools page's ranked lists holds. */
export const TOOL_RANKED_ROWS = 8;

/**
 * `GET /analytics/tools/breakdown`: one page of every tool called over a
 * range, most calls first.
 */
export const analyticsToolsBreakdownQuerySchema = paginationSchema
  .extend({
    from: calendarDateSchema,
    /** Included. */
    to: calendarDateSchema,
    timeZone: timeZoneSchema,
    projectId: uuidSchema.optional(),
  })
  .refine((query) => query.from <= query.to, { path: ['to'] })
  .refine((query) => planStatsDays(query.from, query.to) <= ANALYTICS_MAX_DAYS, {
    path: ['from'],
  });

export type AnalyticsToolsBreakdownQueryDto = z.infer<typeof analyticsToolsBreakdownQuerySchema>;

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

/** One account's window over a Limits range. Times are epoch milliseconds. */
export interface LimitSeries {
  hostId: string;
  agent: string;
  window: PlanLimitWindow;
  /**
   * The window's use per bucket, in percent: the highest level read in it, or
   * the level carried from before while the window lasts, 0 once it reset
   * with nothing read since, null before the first reading and after now.
   */
  values: (number | null)[];
  /** When a window of this series reset inside the range, oldest first. */
  resets: number[];
  /** Windows that were live in the range, and how many of them reached 100%. */
  windows: number;
  windowsFull: number;
  /** The first reading in the range or carried into it; null when none was. */
  measuredFrom: number | null;
}

export type LimitPaceStatus = 'runsOut' | 'doesNotRunOut' | 'ranOut' | 'notMeasured';

/** Why this week's pace could not be read. */
export type LimitPaceGap = 'noReading' | 'noReset' | 'windowEnded' | 'tooEarly' | 'stale';

/**
 * One account's weekly window as of its last reading: how fast it fills, and
 * when it would be full at that rate. Times are epoch milliseconds.
 */
export interface LimitPace {
  hostId: string;
  agent: string;
  status: LimitPaceStatus;
  /** Set when `status` is `notMeasured`. */
  gap: LimitPaceGap | null;
  usedPercent: number | null;
  observedAt: number | null;
  windowStartsAt: number | null;
  resetsAt: number | null;
  /** Percentage points a day, from the window's start to the last reading. */
  perDay: number | null;
  /** The window's use at its reset at that rate. */
  projectedPercent: number | null;
  /** When it reaches 100% at that rate (`runsOut`), or when it did (`ranOut`). */
  runsOutAt: number | null;
}

/** Where AI spend comes from: the agents in sessions, or the bots. */
export const ANALYTICS_SOURCES = ['sessions', 'bots'] as const;
export type AnalyticsSource = (typeof ANALYTICS_SOURCES)[number];

/**
 * The figures every row of Analytics carries. A cost is at API prices, `null`
 * when there were tokens and none of them had a price; a plan share is in
 * percentage points of the window, `null` when no account behind the row
 * reports that window.
 */
export interface AnalyticsTotals {
  attendedSeconds: number;
  openSeconds: number;
  /** Input and output, the way Plan's Stats counts tokens; cache traffic is per model. */
  tokens: number;
  costUsd: number | null;
  /** Input and output of models the price table has no row for. */
  unpricedTokens: number;
  fiveHourPercent: number | null;
  sevenDayPercent: number | null;
  toolCalls: number;
}

/** One source's part of a model's work. */
export interface AnalyticsModelSource {
  tokens: number;
  costUsd: number | null;
  /** A session's model responses, or a bot's assistant messages in its chat. */
  messages: number;
}

export interface AnalyticsModel {
  model: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  tokens: number;
  tokensByDay: number[];
  /** Priced tokens only, per day. */
  costByDay: number[];
  /** Cache reads as a share of all input per day, 0 to 1; null on a day with no input. */
  cacheHitByDay: (number | null)[];
  /** The sessions' model responses; the bots' messages are in `sources.bots`, never summed in. */
  messages: number;
  sessions: number;
  /** The session agents that ran it. */
  agents: string[];
  /** Bots that ran it. */
  bots: number;
  costUsd: number | null;
  sources: Record<AnalyticsSource, AnalyticsModelSource>;
}

/**
 * One source's spend over the range: tokens in the sessions' convention (fresh
 * input, cache reads and writes apart), its cost (`null` when it spent tokens
 * and none had a price), its messages and tool calls.
 */
export interface AnalyticsSourceFigures {
  tokens: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  costUsd: number | null;
  unpricedTokens: number;
  messages: number;
  toolCalls: number;
  tokensByDay: number[];
  costByDay: number[];
}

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
    projectId: uuidSchema.optional(),
  })
  .refine((query) => query.from <= query.to, { path: ['to'] })
  .refine((query) => planStatsDays(query.from, query.to) <= SESSION_ANALYTICS_MAX_DAYS, {
    path: ['from'],
  });

export type SessionAnalyticsQueryDto = z.infer<typeof sessionAnalyticsQuerySchema>;

/**
 * `GET /analytics/sessions/breakdown`: one page of the Sessions tab's table,
 * by session, task or project, the ones that kept agents waiting on you first.
 */
export const sessionAnalyticsBreakdownQuerySchema = paginationSchema
  .extend({
    from: calendarDateSchema,
    /** Included. */
    to: calendarDateSchema,
    timeZone: timeZoneSchema,
    projectId: uuidSchema.optional(),
    group: z.enum(ANALYTICS_BREAKDOWN_GROUPS),
  })
  .refine((query) => query.from <= query.to, { path: ['to'] })
  .refine((query) => planStatsDays(query.from, query.to) <= SESSION_ANALYTICS_MAX_DAYS, {
    path: ['from'],
  });

export type SessionAnalyticsBreakdownQueryDto = z.infer<
  typeof sessionAnalyticsBreakdownQuerySchema
>;

/** Every day from `from` to `to`, both included, `YYYY-MM-DD`. */
export function analyticsDays(from: string, to: string): string[] {
  return Array.from({ length: planStatsDays(from, to) }, (_, i) => addCalendarDays(from, i));
}

/** An MCP tool's server, from the `mcp__server__tool` name agents give it; null for any other tool. */
export function mcpServerOf(tool: string): string | null {
  const match = /^mcp__(.+?)__./.exec(tool);
  return match?.[1] ?? null;
}
