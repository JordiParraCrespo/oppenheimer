import type {
  AnalyticsBreakdownGroup,
  AnalyticsModel,
  AnalyticsSource,
  AnalyticsSourceFigures,
  AnalyticsTotals,
} from '@oppenheimer/shared';

export type {
  AnalyticsBreakdownGroup,
  AnalyticsModel,
  AnalyticsModelSource,
  AnalyticsSource,
  AnalyticsSourceFigures,
  AnalyticsTotals,
} from '@oppenheimer/shared';

/** What an Analytics read asks for: days in the reader's calendar and their timezone. */
export interface AnalyticsQuery {
  from: string;
  to: string;
  timeZone: string;
  projectId?: string;
  /** Whether to read the range before too, for the changes; on unless `false`. */
  compare?: boolean;
}

/** One page of where a range went: the range, the grouping, and which page of how many rows. */
export interface AnalyticsBreakdownQuery {
  from: string;
  to: string;
  timeZone: string;
  projectId?: string;
  group: AnalyticsBreakdownGroup;
  page: number;
  limit: number;
}

/** A session's, a task's or a project's figures over the range. */
export interface AnalyticsBreakdownRow extends AnalyticsTotals {
  id: string;
  /** A session's name or a task's title; `null` for a project, which the reader names. */
  name: string | null;
  /** The session's project or the project the row is; `null` for a task. */
  projectId: string | null;
  sessions: number;
}

/** One page of the breakdown, with where it sits in the whole. */
export interface AnalyticsBreakdown {
  rows: AnalyticsBreakdownRow[];
  /** Rows in the whole breakdown, every page. */
  total: number;
  /** The page answered: the last one when the page asked for is past the end. */
  page: number;
  limit: number;
  pages: number;
}

export interface AnalyticsTool {
  /** An agent's tool in a session, or a bot's own. */
  source: AnalyticsSource;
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
  /** Sessions and bots together; time and the plan's share are the sessions' alone. */
  totals: AnalyticsTotals;
  /** The spend by source; `bots` is `null` when they were left out. */
  bySource: { sessions: AnalyticsSourceFigures; bots: AnalyticsSourceFigures | null };
  /** Whether a picked project left the bots out: a bot has no project. */
  botsLeftOut: boolean;
  openByDay: number[];
  attendedByDay: number[];
  tokensByDay: number[];
  costByDay: number[];
  /** The sessions' messages by clock hour, 24 entries from midnight, in the reader's zone. */
  messagesByHour: number[];
  unpricedModels: string[];
  models: AnalyticsModel[];
  tools: AnalyticsTool[];
  previous: AnalyticsTotals | null;
}
