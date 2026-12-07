/** A workspace's sessions over a span of time, on some repositories. */
export interface SessionPullWindow {
  organizationId: string;
  /** The span's first instant, included. */
  from: Date;
  /** Its last instant, included. */
  to: Date;
  /** GitHub's repository ids, as decimal strings; none reads nothing. */
  githubRepoIds: readonly string[];
}

/** A pull request some session followed, and when the first one began to. */
export interface FollowedPull {
  githubRepoId: string;
  number: number;
  firstFollowedAt: Date;
}

/** One time a session stopped or was closed, as its log has it. */
export interface SessionEnding {
  sessionId: string;
  kind: 'session.stopped' | 'session.closed';
  occurredAt: Date;
}

/** When a session was created: the start a review's duration is timed from. */
export interface SessionStart {
  sessionId: string;
  createdAt: Date;
}

/**
 * The sessions module's published read of what its sessions' logs say about
 * pull requests, for Analytics' GitHub tab: which pull requests an agent
 * asked to follow (`pull.watched` with `watch: true`), and when sessions
 * stopped or closed. Read from the log, which is kept, not from the fold
 * (`work_session.watchedPulls`, `stoppedAt`), which a close or a restart
 * clears. A read port: it hands out rows and no aggregate. Bound to
 * `SESSION_PULL_ACTIVITY_READER`, exported by `SessionsModule`.
 */
export interface SessionPullActivityReader {
  /**
   * The pull requests on these repositories that a session of the workspace
   * asked to follow in the span, each once, with the first time in it.
   */
  followedPulls(window: SessionPullWindow): Promise<FollowedPull[]>;
  /**
   * Every stop and close the logs of these sessions hold, oldest first;
   * sessions of another workspace, and unknown ids, have none.
   */
  endings(organizationId: string, sessionIds: readonly string[]): Promise<SessionEnding[]>;
  /** When each of these sessions was created; another workspace's, and unknown ids, are left out. */
  starts(organizationId: string, sessionIds: readonly string[]): Promise<SessionStart[]>;
}
