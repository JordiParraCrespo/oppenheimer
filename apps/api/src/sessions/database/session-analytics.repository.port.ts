import type { HostId, OrganizationId, ProjectId, SessionId, UserId } from '@oppenheimer/shared';
import type { PlanLimitWindow } from '@oppenheimer/shared/protocol';
import type { ActivitySession } from '../domain/activity/session-activity.policy';

/** One person's range in one workspace, cut into days of `timeZone`. */
export interface SessionAnalyticsRange {
  organizationId: OrganizationId;
  /** Whose time is read; tokens, tools and the plan are the workspace's. */
  userId: UserId;
  /** The first day, `YYYY-MM-DD`, in `timeZone`. */
  from: string;
  /** The last day, included, `YYYY-MM-DD`, in `timeZone`. */
  to: string;
  /** IANA zone the days are cut in. The caller validates it. */
  timeZone: string;
}

/** The session an analytics row is about, with what the read groups it by. */
interface SessionKey {
  sessionId: SessionId;
  projectId: ProjectId;
  /** Null for a cloud session, which runs on no host of ours. */
  hostId: HostId | null;
  agent: string;
}

/** One person's time on one session in one day. */
export interface SessionAttentionDay extends SessionKey {
  day: string;
  openSeconds: number;
  attendedSeconds: number;
}

/** One session's tokens of one model in one hour, every transcript file of it summed. */
export interface SessionTokenHour extends SessionKey {
  /** Epoch milliseconds, on the hour. */
  hourStart: number;
  /** The day that hour starts in, `YYYY-MM-DD`, in the range's zone. */
  day: string;
  /** The clock hour that hour starts in, 0 to 23, in the range's zone (15 for 15:30). */
  hourOfDay: number;
  model: string;
  messages: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

/** One session's calls of one tool over the range. */
export interface SessionToolTotal extends SessionKey {
  tool: string;
  calls: number;
  /** Null when no report said how many failed. */
  errors: number | null;
}

/** One project's calls of one tool in one day, every session in it summed. */
export interface SessionToolDay {
  projectId: ProjectId;
  /** `YYYY-MM-DD`, in the range's zone. */
  day: string;
  tool: string;
  calls: number;
  /** Null when no report said how many failed. */
  errors: number | null;
}

/** One reading of a plan window on one host for one agent. */
export interface PlanLimitReading {
  hostId: HostId;
  agent: string;
  window: PlanLimitWindow;
  /** Epoch milliseconds. */
  observedAt: number;
  usedPercent: number;
  /** When the window resets, epoch milliseconds; null when the agent did not say. */
  resetsAt: number | null;
}

/** A session as an analytics row names it. */
export interface SessionLabel {
  sessionId: SessionId;
  name: string;
  projectId: ProjectId;
  agent: string;
}

/**
 * The sessions module's published read of what its sessions measured, for
 * Analytics: a person's time from `session_attention`, the runner meter's
 * tokens, tools and plan readings. A read port: it aggregates and hands out
 * no aggregate. Rows carry their session's project rather than being filtered
 * by it, because the plan's share of one project is split among every session
 * on the account. Bound to `SESSION_ANALYTICS_READER`, exported by
 * `SessionsModule`.
 */
export interface SessionAnalyticsReader {
  /** The person's time per day and session over the range. */
  attentionByDay(range: SessionAnalyticsRange): Promise<SessionAttentionDay[]>;
  /** Tokens per hour, session and model over the range. */
  tokensByHour(range: SessionAnalyticsRange): Promise<SessionTokenHour[]>;
  /** Tool calls per session and tool over the range. */
  toolTotals(range: SessionAnalyticsRange): Promise<SessionToolTotal[]>;
  /** Tool calls per day, project and tool over the range. */
  toolsByDay(range: SessionAnalyticsRange): Promise<SessionToolDay[]>;
  /**
   * The workspace's plan readings over the range, and for each host, agent
   * and window the last one in the week before it and the highest of its
   * newest window there, which together set where the first rise starts.
   * Oldest first.
   */
  planReadings(range: SessionAnalyticsRange): Promise<PlanLimitReading[]>;
  /** The range's first instant and the one after its last, in epoch milliseconds. */
  bounds(range: SessionAnalyticsRange): Promise<{ start: number; end: number }>;
  /**
   * The workspace's sessions that lived in the range (one project's when
   * `projectId` names one), every one of them, each with its log's agent
   * states, lifecycle and followed pull requests: the last of them before the
   * range, then every one in it, a repeated observation of one state dropped.
   */
  activity(range: SessionAnalyticsRange, projectId: ProjectId | null): Promise<ActivitySession[]>;
  /** Names of the workspace's sessions among `sessionIds`; others are absent. */
  labels(organizationId: OrganizationId, sessionIds: readonly SessionId[]): Promise<SessionLabel[]>;
}
