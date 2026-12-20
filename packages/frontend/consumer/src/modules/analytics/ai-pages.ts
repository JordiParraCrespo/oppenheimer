import type { LimitPace, LimitSeries } from '@oppenheimer/shared';
import type { PlanLimitWindow } from '@oppenheimer/shared/protocol';
import type { AnalyticsSource } from './analytics';

export type {
  LimitPace,
  LimitPaceGap,
  LimitPaceStatus,
  LimitSeries,
} from '@oppenheimer/shared';
export type PlanWindow = PlanLimitWindow;

/** What a Tools page read asks for: days in the reader's calendar, their zone, and maybe one project. */
export interface ToolAnalyticsQuery {
  from: string;
  to: string;
  timeZone: string;
  projectId?: string;
}

/** Calls, and how many failed: `null` when no agent behind them said. */
export interface ToolCalls {
  calls: number;
  errors: number | null;
  /** The calls whose agent said whether they failed: what a failure rate divides by. */
  measuredCalls: number;
}

export interface ToolAnalyticsTool extends ToolCalls {
  source: AnalyticsSource;
  tool: string;
  /** The MCP server of an agent's MCP tool; `null` for an agent's own tools and every bot's. */
  server: string | null;
  /** Calls in the range before; 0 for a tool that appeared. */
  previousCalls: number;
}

/** A tool ranked by how often it failed: failures over its reported calls, 0 to 1. */
export interface ToolAnalyticsFailingTool extends ToolAnalyticsTool {
  rate: number;
}

/** What a page of the Tools page's table asks for: the page's range and project, and the page. */
export interface ToolAnalyticsBreakdownQuery extends ToolAnalyticsQuery {
  page: number;
  limit: number;
}

/** One page of every tool called in the range, most calls first, with where it sits in the whole. */
export interface ToolAnalyticsBreakdown {
  rows: ToolAnalyticsTool[];
  /** Tools in the whole table, every page. */
  total: number;
  /** The page answered: the last one when the page asked for is past the end. */
  page: number;
  limit: number;
  pages: number;
}

export interface ToolAnalyticsServer extends ToolCalls {
  server: string;
  tools: number;
  callsByDay: number[];
}

/**
 * The tools the agents and the bots called over a range, by day (in the order
 * of `days`), MCP server and source, against the range before, with the tools
 * that grew and failed most. Every tool is a page at a time, `ToolAnalyticsBreakdown`.
 * `bots` figures are `null` when a picked project left them out.
 */
export interface ToolAnalytics {
  from: string;
  to: string;
  previousFrom: string;
  previousTo: string;
  botsLeftOut: boolean;
  days: string[];
  totals: ToolCalls & { tools: number; newTools: number; previousCalls: number };
  bySource: { sessions: ToolCalls; bots: ToolCalls | null };
  callsByDay: { sessions: number[]; bots: number[] | null };
  errorsByDay: number[];
  /** The tools that grew most against the range before, ranked over every tool. */
  grown: ToolAnalyticsTool[];
  /** The tools that failed most often, of those with enough reported calls. */
  failing: ToolAnalyticsFailingTool[];
  servers: ToolAnalyticsServer[];
}

/** What a Limits page read asks for. A window is an account's, so it takes no project. */
export interface LimitAnalyticsQuery {
  from: string;
  to: string;
  timeZone: string;
}

/** The plan's windows over a range, as the sessions' agents reported them. */
export interface LimitAnalytics {
  from: string;
  to: string;
  days: string[];
  now: number;
  /** Each point's start, epoch milliseconds. */
  buckets: number[];
  series: LimitSeries[];
  pace: LimitPace[];
}
