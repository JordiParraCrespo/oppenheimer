import type {
  AnalyticsModel,
  AnalyticsSource,
  AnalyticsSourceFigures,
  AnalyticsTotals,
} from '@oppenheimer/shared';

export type {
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
  sessions: AnalyticsSession[];
  sessionsTruncated: boolean;
  projects: AnalyticsProject[];
  tasks: AnalyticsTask[];
  previous: AnalyticsTotals | null;
}
