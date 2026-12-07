import type { AnalyticsSource } from './analytics';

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

export type PlanWindow = 'five_hour' | 'seven_day';

/** One account's window over the range, a value per bucket (`null` where nothing is known). */
export interface LimitSeries {
  hostId: string;
  agent: string;
  window: PlanWindow;
  values: (number | null)[];
  /** Epoch milliseconds. */
  resets: number[];
  windows: number;
  windowsFull: number;
  measuredFrom: number | null;
}

export type LimitPaceStatus = 'runsOut' | 'doesNotRunOut' | 'ranOut' | 'notMeasured';
export type LimitPaceGap = 'noReading' | 'noReset' | 'windowEnded' | 'tooEarly' | 'stale';

/** One account's weekly window as of its last reading. Times are epoch milliseconds. */
export interface LimitPace {
  hostId: string;
  agent: string;
  status: LimitPaceStatus;
  gap: LimitPaceGap | null;
  usedPercent: number | null;
  observedAt: number | null;
  windowStartsAt: number | null;
  resetsAt: number | null;
  perDay: number | null;
  projectedPercent: number | null;
  runsOutAt: number | null;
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
