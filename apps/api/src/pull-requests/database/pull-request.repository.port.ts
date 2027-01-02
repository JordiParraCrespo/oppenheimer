import type { AccessScope } from '@oppenheimer/backend-authz';
import type {
  GithubRefusal,
  OrganizationId,
  PullRequestLane,
  PullRequestQueueName,
  PullRequestScope,
} from '@oppenheimer/shared';
import type { ReadGap } from '../../github/application/pull-requests/pull-request-access.port';
import type { RepositoryAddress } from '../../github/domain/repository-address.types';
import type { LaneReason } from '../domain/pull-request-lane.policy';
import type { MergeBlocker, MergeFacts } from '../domain/pull-request-merge.policy';
import type { RepositoryWalk, StoredVersion } from '../domain/pull-request-sync.policy';

/**
 * One pull request of a watched repository as GitHub last answered for it,
 * with what the policies made of it then: its lane, what holds it, the gaps
 * GitHub left. Whose it is depends on who reads, so it is not stored.
 */
export interface StoredPullRequest {
  organizationId: OrganizationId;
  address: RepositoryAddress;
  repository: string;
  number: number;
  title: string;
  authorLogin: string;
  headRef: string;
  headSha: string;
  draft: boolean;
  requestedReviewers: string[];
  lane: PullRequestLane;
  laneReason: LaneReason;
  additions: number;
  deletions: number;
  checks: MergeFacts['checks'];
  blocker: MergeBlocker | null;
  mergeable: boolean;
  gaps: ReadGap[];
  htmlUrl: string;
  openedAt: Date;
  githubUpdatedAt: Date;
  /** Null while open; a closed one is kept until its repository's next reconcile. */
  closedAt: Date | null;
  /** When GitHub last listed or answered for it. */
  syncedAt: Date;
  /** When GitHub last answered for it, its parts read: whole only when `gaps` holds no "not now" (`isReadWhole`). */
  readAt: Date;
}

/** One page of the queue: what the reader asked for, narrowed in SQL. */
export interface PullRequestQueueFilter {
  queue: PullRequestQueueName;
  lane?: PullRequestLane;
  /** Text in the title, branch, repository or author, or the number. */
  q?: string;
  page: number;
  limit: number;
  /** The repositories the reader watches: nothing else is read. */
  githubRepoIds: number[];
  /** Whose the pull requests are is decided against it; null until the reader connects GitHub. */
  viewerLogin: string | null;
}

/** How many open pull requests a scope and lane hold, under the search. */
export interface PullRequestTally {
  scope: PullRequestScope;
  lane: PullRequestLane;
  count: number;
  /** Nothing holds them. */
  ready: number;
  conflicts: number;
  /** The longest wait's start. */
  oldestOpenedAt: Date;
}

export interface PullRequestQueuePage {
  rows: { pull: StoredPullRequest; scope: PullRequestScope }[];
  /** Rows the filter keeps across every page. */
  total: number;
  /** Every scope and lane under the search, whatever the page asked for, so the counts never disagree with the list. */
  tallies: PullRequestTally[];
  /** What GitHub did not give on the reads that wrote the rows, once each. */
  gaps: ReadGap[];
}

/** Where one watched repository's rows stand against GitHub. */
export interface RepositorySyncState {
  githubRepoId: number;
  /** Null until GitHub answered for it whole. */
  syncedAt: Date | null;
  refusal: GithubRefusal | null;
  /** GitHub listed a pull request whose reads kept failing, never stored: the queue is missing it. */
  unread: boolean;
}

/** A repository one workspace watches, due to be reconciled. */
export interface DueRepository {
  organizationId: OrganizationId;
  githubRepoId: number;
}

/**
 * The stored pull requests of watched repositories and their sync state. The
 * reader's reads are narrowed to its workspace by the scope; the writes are the
 * sync's, which runs for one workspace at a time and names it.
 */
export interface PullRequestRepositoryPort {
  page(scope: AccessScope, filter: PullRequestQueueFilter): Promise<PullRequestQueuePage>;
  syncStates(scope: AccessScope, githubRepoIds: number[]): Promise<RepositorySyncState[]>;

  /**
   * Writes each row unless the stored one is from a newer answer of GitHub's
   * (`githubUpdatedAt`), so a late or cached read never undoes a newer one.
   */
  upsert(rows: StoredPullRequest[]): Promise<void>;
  /**
   * One pass of the repository's reconcile: writes the rows, marks every
   * listed one as seen at `writtenAt` (one stored but not read again this
   * pass is still open), and, once a walk has listed every open pull request
   * (`sweepBefore`, when the walk began), removes what nothing listed or
   * wrote since. A walk cut short sweeps nothing.
   */
  reconcile(input: {
    organizationId: OrganizationId;
    githubRepoId: number;
    rows: StoredPullRequest[];
    listed: number[];
    writtenAt: Date;
    sweepBefore: Date | null;
  }): Promise<void>;
  /** The version of GitHub's answer each stored pull request of the repository holds, when it was read, and what of its parts GitHub refused then. */
  storedVersionsForSystem(
    organizationId: OrganizationId,
    githubRepoId: number,
  ): Promise<Map<number, StoredVersion>>;
  /** Where the repository's walk stands: none under way is `IDLE_WALK`. */
  walkForSystem(organizationId: OrganizationId, githubRepoId: number): Promise<RepositoryWalk>;
  /**
   * Marks one closed, unless the stored row is from a newer answer than
   * `updatedAt`. False when no row was stored for it: a reconcile may be about
   * to write it open, so the caller reads it again.
   */
  close(
    organizationId: OrganizationId,
    githubRepoId: number,
    number: number,
    updatedAt: Date,
  ): Promise<boolean>;
  /**
   * Every row of the repository in the workspace, and its sync state, when
   * nobody there watches it any more; nothing when a watch exists by then,
   * so an unwatch racing a new watch never takes the new one's sync row.
   */
  dropRepository(organizationId: OrganizationId, githubRepoId: number): Promise<void>;
  /** The repository's rows only, its sync state kept: GitHub says it is gone for this reader. */
  clearRepository(organizationId: OrganizationId, githubRepoId: number): Promise<void>;

  /** Starts tracking a repository someone in the workspace watches, due now. Idempotent. */
  track(organizationId: OrganizationId, githubRepoId: number): Promise<void>;
  recordSync(input: {
    organizationId: OrganizationId;
    githubRepoId: number;
    /** Set when GitHub answered for it whole; absent leaves the last one. */
    syncedAt?: Date;
    refusal: GithubRefusal | null;
    dueAt: Date;
    /** Where the walk resumes next pass; both null once it ended or was given up. */
    walk: RepositoryWalk;
  }): Promise<void>;
  /** Claims the repositories due by `now`, oldest due first, holding each until `leaseUntil`. */
  claimDue(now: Date, leaseUntil: Date, limit: number): Promise<DueRepository[]>;
  /** The workspaces that watch a repository: who a webhook about it concerns. */
  organizationsTrackingForSystem(githubRepoId: number): Promise<OrganizationId[]>;
  /** The open pull requests of a repository whose head is a commit, in one workspace. */
  numbersAtHeadForSystem(
    organizationId: OrganizationId,
    githubRepoId: number,
    headSha: string,
  ): Promise<number[]>;
}
