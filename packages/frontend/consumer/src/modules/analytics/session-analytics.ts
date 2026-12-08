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

export interface SessionAnalyticsSession extends SessionAnalyticsFigures {
  sessionId: string;
  name: string;
  projectId: string;
  hostId: string | null;
  agent: string;
  place: SessionAnalyticsPlace;
  origin: SessionAnalyticsOrigin;
  taskIds: string[];
  failedStarts: number;
}

export interface SessionAnalyticsProject extends SessionAnalyticsFigures {
  projectId: string;
  sessions: number;
}

export interface SessionAnalyticsTask extends SessionAnalyticsFigures {
  taskId: string;
  title: string;
  sessions: number;
}

export interface SessionWaitingDay {
  medianSeconds: number | null;
  p75Seconds: number | null;
  answers: number;
}

/**
 * What the sessions did over a range, by day (in the order of `days`) in the
 * reader's zone: the agents' working, waiting-on-you and idle seconds, how
 * long the person took to answer, starts by origin and agent, where they ran,
 * and by session, project and task. `truncated` says the read took only the
 * most recently active sessions.
 */
export interface SessionAnalytics {
  from: string;
  to: string;
  timeZone: string;
  projectId: string | null;
  days: string[];
  truncated: boolean;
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
  sessions: SessionAnalyticsSession[];
  projects: SessionAnalyticsProject[];
  tasks: SessionAnalyticsTask[];
}
