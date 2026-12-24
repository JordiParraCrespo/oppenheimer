import { assignProps } from '@oppenheimer/frontend-core/kernel';
import type {
  CiFindingFlake,
  CiFindingRelation,
  MergeMethod,
  PullRequestAnalyticsRange,
  PullRequestLane,
  PullRequestQueueName,
  PullRequestScope,
} from '@oppenheimer/shared/schemas/pull-request';

export type {
  CiFindingRelation,
  MergeMethod,
  PullRequestAnalyticsRange,
  PullRequestLane,
  PullRequestQueueName,
  PullRequestScope,
};

/**
 * The source of a repository read through the person's own GitHub tokens: the
 * API answers its installation as null and takes this segment in its place.
 */
const TOKENS_SOURCE = 'tokens';

/** The installation a row names, or {@link TOKENS_SOURCE} for one read through a token. */
export function sourceOf(installationId: string | null): string {
  return installationId ?? TOKENS_SOURCE;
}

/**
 * A pull request is GitHub's: the console names one by the installation that
 * reaches it (or {@link TOKENS_SOURCE}), the repository and its number, and
 * keeps nothing of it.
 */
export interface PullRequestAddress {
  installationId: string;
  githubRepoId: number;
  number: number;
}

/** `unavailable`: GitHub would not show them, which is not the same as a commit with none. */
export type PullRequestChecks = 'passing' | 'failing' | 'running' | 'none' | 'unavailable';

/** Why GitHub did not answer a read: no access, gone, asked to wait, or no answer. */
export type ReadRefusal = 'forbidden' | 'not_found' | 'rate_limited' | 'failed';

/** What GitHub did not give on a read: what of it, and the refusal it gave. It names no repository. */
export interface UnreadableRepository {
  /** `repository`: nothing could be listed; `pull_requests`: some could not be read; else that part of some. */
  what: 'repository' | 'pull_requests' | 'files' | 'checks' | 'reviews';
  refusal: ReadRefusal;
}

/** What holds a pull request, the first that applies; null when it can merge. */
export type PullRequestBlocker =
  | 'draft'
  | 'conflicts'
  | 'checks_failing'
  | 'checks_running'
  | 'checks_unavailable'
  | 'changes_requested'
  | 'behind'
  | 'approval_required';

/** Why the lane policy put it where it is; the console words it. */
export type LaneReason =
  | { code: 'risky_path'; path: string }
  | { code: 'large_change'; lines: number }
  | { code: 'docs_tests_config'; files: number }
  | { code: 'small_change'; lines: number; files: number }
  | { code: 'medium_change'; lines: number; files: number }
  /** GitHub did not give the files: size alone, never quick. */
  | { code: 'files_unread'; lines: number };

/** What a {@link PullRequestEntity} is made from: every field, the defaulted ones optional. */
export type PullRequestEntityProps = Pick<
  PullRequestEntity,
  | 'installationId'
  | 'githubRepoId'
  | 'repository'
  | 'number'
  | 'title'
  | 'author'
  | 'authorKind'
  | 'headRef'
  | 'scope'
  | 'lane'
  | 'laneReason'
  | 'additions'
  | 'deletions'
  | 'checks'
  | 'mergeable'
  | 'blocker'
  | 'waitingSeconds'
  | 'draft'
  | 'htmlUrl'
  | 'checksRefusal'
  | 'unread'
  | 'headSha'
  | 'openedAt'
>;

/** One row of the queue. */
export class PullRequestEntity {
  readonly installationId!: string;
  readonly githubRepoId!: number;
  /** `acme-labs/xrp-mobile`. */
  readonly repository!: string;
  readonly number!: number;
  readonly title!: string;
  /** A GitHub login. */
  readonly author!: string;
  /** A session's when its branch is one a session pushed. */
  readonly authorKind!: 'session' | 'person';
  readonly headRef!: string;
  readonly scope!: PullRequestScope;
  readonly lane!: PullRequestLane;
  readonly laneReason!: LaneReason;
  readonly additions!: number;
  readonly deletions!: number;
  readonly checks!: PullRequestChecks;
  readonly mergeable!: boolean;
  readonly blocker!: PullRequestBlocker | null;
  readonly waitingSeconds!: number;
  readonly draft!: boolean;
  readonly htmlUrl!: string;
  /** Why the checks are `unavailable`; null when GitHub showed them. */
  readonly checksRefusal!: ReadRefusal | null;
  /** What GitHub did not give on this read; an unread part is not an empty one. */
  readonly unread!: readonly ('files' | 'reviews')[];
  /** The head commit this read saw: a new push is a new wait (the Inbox's key). */
  readonly headSha!: string;
  /** When it was opened, from `waitingSeconds` at the moment of the read. */
  readonly openedAt!: Date;

  constructor(props: PullRequestEntityProps) {
    assignProps(this, props);
  }

  get address(): PullRequestAddress {
    return {
      installationId: this.installationId,
      githubRepoId: this.githubRepoId,
      number: this.number,
    };
  }

  /** `xrp-mobile #12`: the repository's own name, as the queue writes it. */
  get reference(): string {
    return `${this.repository.split('/').pop() ?? this.repository} #${this.number}`;
  }

  get canMerge(): boolean {
    return this.blocker === null;
  }

  get hasConflicts(): boolean {
    return this.blocker === 'conflicts' || !this.mergeable;
  }
}

export interface PullRequestQueue {
  /** Every page the walk read, in the queue's order. */
  items: PullRequestEntity[];
  /** How many open pull requests the queue holds; more than `items` when the walk stopped short. */
  total: number;
  /** Why the walk ended before the last page; the rows it read are kept. Null when it did not. */
  stoppedShort: Error | null;
  /** Watched repositories this read could not fully answer. */
  unreadable: UnreadableRepository[];
  /**
   * A watched repository has not been read from GitHub whole yet, so some of
   * its pull requests may be missing: not an empty queue. Ask again while true.
   */
  syncing: boolean;
  /** When the least recently read watched repository was last read whole; null while syncing. */
  syncedAt: Date | null;
  /** Every open pull request (`all`) and each scope's share of them. */
  scopes: Record<PullRequestQueueName, number>;
  /** Within the queue asked for. */
  lanes: Record<PullRequestLane, number>;
  readyToMerge: number;
  withConflicts: number;
  oldestWaitingSeconds: number | null;
  /** Null until the caller connects GitHub: nothing is done in their name before. */
  viewerLogin: string | null;
}

export interface WatchedRepository {
  installationId: string;
  githubRepoId: number;
  fullName: string;
  isPrivate: boolean;
  watching: boolean;
}

/** What a page of repositories is narrowed to; a default is left out. */
export interface RepositoriesFilter {
  /** Only the watched ones (`true`), only the others (`false`), or both. */
  watching?: boolean;
  /** Text in `owner/repo`. */
  q?: string;
  page?: number;
  limit?: number;
}

/** One page of repositories, by full name, with where it sits in the whole. */
export interface RepositoryPage {
  items: WatchedRepository[];
  total: number;
  page: number;
  limit: number;
  pages: number;
}

/** A figure this period and the one before. */
export interface AnalyticsFigure {
  value: number;
  previous: number;
}

/** A median in hours; null when nothing was measured. */
export interface AnalyticsMedian {
  value: number | null;
  previous: number | null;
}

export interface PullRequestAnalytics {
  range: PullRequestAnalyticsRange;
  /** False when more closed in the window than one read takes in full: the figures count the most recent. */
  complete: boolean;
  unreadable: UnreadableRepository[];
  /**
   * ISO 8601, not `Date`. These numbers are kept in the browser's storage, and
   * what comes back from JSON is a string: a `Date` here is a crash on the
   * first read after a reload, not a type error anywhere the compiler looks.
   */
  from: string;
  to: string;
  created: AnalyticsFigure;
  merged: AnalyticsFigure;
  reviewedByYou: AnalyticsFigure;
  waitForReview: AnalyticsMedian;
  waitForReviewAgents: AnalyticsMedian;
  waitForReviewPeople: AnalyticsMedian;
  timeToMerge: AnalyticsMedian;
  /** `YYYY-MM-DD`, oldest first: a day each, or the Monday of a week over a quarter. */
  days: { date: string; created: number; merged: number }[];
  /** What one entry of `days` covers. */
  bucket: 'day' | 'week';
  lanes: ({ lane: PullRequestLane } & AnalyticsFigure)[];
  waiting: { reason: PullRequestBlocker; value: number; medianHours: number | null }[];
  /**
   * The project the read was narrowed to: the repositories it holds and, of
   * those, the ones watched, the only ones counted. Null for every watched
   * repository.
   */
  project: { repositories: number; watched: number } | null;
  /** Failures someone diagnosed, one per check and head commit: not every red run. */
  ci: PullRequestAnalyticsCi;
  /** Pull requests sessions followed, and what came of them. */
  agentFunnel: PullRequestAnalyticsFunnel;
  /** Pull requests reviewed in a session, and how long each review took. */
  reviewSessions: PullRequestAnalyticsReviews;
}

/** One diagnosis, newest first. ISO 8601 for the same reason as the period's bounds. */
interface AnalyticsCiFinding extends PullRequestAddress {
  repository: string;
  check: string;
  rootCause: string;
  flake: CiFindingFlake;
  relation: CiFindingRelation;
  createdAt: string;
}

export interface PullRequestAnalyticsCi {
  diagnosed: number;
  flaky: number;
  /** 0 to 1; null when nothing was diagnosed, which is not 0%. */
  flakyShare: number | null;
  /** The most diagnosed checks, at most eight. */
  checks: { check: string; diagnosed: number; flaky: number }[];
  /** How many checks were diagnosed in all. */
  checkCount: number;
  /** Every relation, zero included. */
  relations: { relation: CiFindingRelation; value: number }[];
  latest: AnalyticsCiFinding[];
}

interface PullRequestAnalyticsFunnel {
  followed: number;
  merged: number;
  /** Closed without merging. */
  closed: number;
  /** Not among the closed pull requests read: open, or past a capped read. */
  notClosed: number;
  /** 0 to 1; null when no session followed one. */
  mergedShare: number | null;
}

interface AnalyticsReviewSession extends PullRequestAddress {
  sessionId: string;
  repository: string;
  title: string;
  createdAt: string;
  /** Hours to its first stop or close; null while it has neither. */
  hours: number | null;
}

interface PullRequestAnalyticsReviews {
  started: number;
  finished: number;
  /** Still open: counted, never measured. */
  open: number;
  medianHours: number | null;
  p75Hours: number | null;
  /** The newest ten; `started` is how many there are in all. */
  latest: AnalyticsReviewSession[];
}
