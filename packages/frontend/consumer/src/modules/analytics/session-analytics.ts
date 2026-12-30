import type { AnalyticsBreakdownGroup } from '@oppenheimer/shared';

/** What a Sessions tab read asks for: days in the reader's calendar, their zone, and maybe one project. */
export interface SessionAnalyticsQuery {
  from: string;
  to: string;
  timeZone: string;
  projectId?: string;
}

export type SessionAnalyticsOrigin = 'person' | 'automation' | 'review' | 'bot';
export type SessionAnalyticsPlace = 'worktree' | 'folder' | 'cloud';

/**
 * The range's headline. A time is `null` when no agent reported a state in
 * the range, an answer time when nothing was answered, sessions per task when
 * no task holds a session: not measured, never zero.
 */
export interface SessionAnalyticsTotals {
  sessions: number;
  started: number;
  failedStarts: number;
  restarts: number;
  measuredSessions: number;
  workingSeconds: number | null;
  blockedSeconds: number | null;
  idleSeconds: number | null;
  answers: number;
  answerMedianSeconds: number | null;
  answerP75Seconds: number | null;
  sessionsPerTask: number | null;
  tasks: number;
  pullsFollowed: number;
}

/** A session's, project's or task's figures; a cost is `null` when nothing was metered or priced. */
export interface SessionAnalyticsFigures {
  durationSeconds: number;
  workingSeconds: number | null;
  blockedSeconds: number | null;
  restarts: number;
  pullsFollowed: number;
  attendedSeconds: number;
  costUsd: number | null;
}

/** One page of the Sessions tab's table: the range, the grouping, and which page of how many rows. */
export interface SessionAnalyticsBreakdownQuery extends SessionAnalyticsQuery {
  group: AnalyticsBreakdownGroup;
  page: number;
  limit: number;
}

/** A session's, task's or project's row of the Sessions tab's table. */
export interface SessionAnalyticsBreakdownRow extends SessionAnalyticsFigures {
  id: string;
  /** A session's name or a task's title; `null` for a project, which the reader names. */
  name: string | null;
  /** The session's project or the project the row is; `null` for a task. */
  projectId: string | null;
  sessions: number;
}

/** One page of the Sessions tab's table, with where it sits in the whole. */
export interface SessionAnalyticsBreakdown {
  rows: SessionAnalyticsBreakdownRow[];
  /** Rows in the whole table, every page. */
  total: number;
  /** The page answered: the last one when the page asked for is past the end. */
  page: number;
  limit: number;
  pages: number;
}

export interface SessionWaitingDay {
  medianSeconds: number | null;
  p75Seconds: number | null;
  answers: number;
}

/**
 * What the sessions did over a range, by day (in the order of `days`) in the
 * reader's zone: the agents' working, waiting-on-you and idle seconds, how
 * long the person took to answer, starts by origin and agent, and where they
 * ran, over every session that lived in the range. The same sessions by
 * session, task or project are `SessionAnalyticsBreakdown`, a page at a time.
 */
export interface SessionAnalytics {
  from: string;
  to: string;
  timeZone: string;
  projectId: string | null;
  days: string[];
  totals: SessionAnalyticsTotals;
  workingByDay: number[];
  blockedByDay: number[];
  idleByDay: number[];
  waitingByDay: SessionWaitingDay[];
  /** The clock hour waits began in that took longest to answer; `null` with too few answers. */
  slowestHour: { hour: number; medianSeconds: number; answers: number } | null;
  startsByDay: Record<SessionAnalyticsOrigin | 'failed', number[]>;
  agents: { agent: string; started: number; failed: number }[];
  places: { place: SessionAnalyticsPlace; sessions: number }[];
  hosts: { hostId: string; sessions: number; workingSeconds: number }[];
}
