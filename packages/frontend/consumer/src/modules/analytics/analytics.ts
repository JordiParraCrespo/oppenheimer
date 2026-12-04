/** What an Analytics read asks for: days in the reader's calendar and their timezone. */
export interface AnalyticsQuery {
  from: string;
  to: string;
  timeZone: string;
  projectId?: string;
  /** Whether to read the range before too, for the changes; on unless `false`. */
  compare?: boolean;
}

/**
 * The figures every row carries. A cost is `null` when there were tokens and
 * none had a price; a plan share is `null` when no account behind the row
 * reports that window.
 */
export interface AnalyticsTotals {
  attendedSeconds: number;
  openSeconds: number;
  tokens: number;
  costUsd: number | null;
  unpricedTokens: number;
  fiveHourPercent: number | null;
  sevenDayPercent: number | null;
  toolCalls: number;
}

export interface AnalyticsSession extends AnalyticsTotals {
  sessionId: string;
  name: string;
  projectId: string;
  agent: string;
  taskIds: string[];
}

export interface AnalyticsProject extends AnalyticsTotals {
  projectId: string;
  sessions: number;
}

export interface AnalyticsTask extends AnalyticsTotals {
  taskId: string;
  title: string;
  sessions: number;
}

export interface AnalyticsModel {
  model: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  tokens: number;
  tokensByDay: number[];
  messages: number;
  sessions: number;
  costUsd: number | null;
}

export interface AnalyticsTool {
  tool: string;
  /** The MCP server of an `mcp__server__tool`; `null` for the agent's own tools. */
  server: string | null;
  calls: number;
  /** `null` when the agent did not say which calls failed. */
  errors: number | null;
  previousCalls: number | null;
}

/**
 * A person's analytics over a range: their own time on sessions, and the
 * workspace's tokens, cost at API prices, plan share, models and tools, by
 * day (in the order of `days`), session, project and task, with the totals of
 * the range of the same length before it.
 */
export interface Analytics {
  from: string;
  to: string;
  days: string[];
  totals: AnalyticsTotals;
  openByDay: number[];
  attendedByDay: number[];
  tokensByDay: number[];
  costByDay: number[];
  /** The agents' messages by clock hour, 24 entries from midnight, in the reader's zone. */
  messagesByHour: number[];
  unpricedModels: string[];
  models: AnalyticsModel[];
  tools: AnalyticsTool[];
  sessions: AnalyticsSession[];
  sessionsTruncated: boolean;
  projects: AnalyticsProject[];
  tasks: AnalyticsTask[];
  previous: AnalyticsTotals | null;
}
