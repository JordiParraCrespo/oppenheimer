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
  callsByDay: number[];
  errorsByDay: number[];
  /** Calls in the range before; 0 for a tool that appeared. */
  previousCalls: number;
}

export interface ToolAnalyticsServer extends ToolCalls {
  server: string;
  tools: number;
  callsByDay: number[];
}

/**
 * The tools the agents and the bots called over a range, by day (in the order
 * of `days`), tool, MCP server and source, each against the range before.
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
  tools: ToolAnalyticsTool[];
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
