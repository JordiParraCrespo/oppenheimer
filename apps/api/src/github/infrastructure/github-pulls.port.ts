/**
 * GitHub's pull request endpoints, in this module's vocabulary, called with a
 * token the caller supplies: an installation token to read, the person's own
 * user token to act. Nothing of GitHub's wire shape crosses this line.
 */

import type { GithubRefusal, MergeMethod, PullRequestCheckState } from '@oppenheimer/shared';
import type { GithubListRead } from './github-app.port';

/** How a head's checks stand once GitHub answered: a refused read is no state of its own here. */
export type GithubCheckState = Exclude<PullRequestCheckState, 'unavailable'>;

export interface GithubPullRequestSummary {
  number: number;
  title: string;
  htmlUrl: string;
  authorLogin: string;
  authorIsBot: boolean;
  draft: boolean;
  state: 'open' | 'closed';
  merged: boolean;
  headRef: string;
  headSha: string;
  baseRef: string;
  /** ISO 8601. */
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
  mergedAt: string | null;
  /** Logins asked to review and not yet reviewed. Teams are left out. */
  requestedReviewers: string[];
}

export interface GithubPullRequestDetail extends GithubPullRequestSummary {
  /** GitHub's global node id, which its GraphQL API names a pull request by. */
  nodeId: string;
  body: string;
  additions: number;
  deletions: number;
  changedFiles: number;
  /** Null while GitHub is still computing it. */
  mergeable: boolean | null;
  /** GitHub's `mergeable_state`: `clean`, `blocked`, `behind`, `dirty`, `unstable`, `draft`, `unknown`. */
  mergeableState: string;
  /** Whether the head branch lives in another repository than the base. */
  fromFork: boolean;
}

export interface GithubPullRequestFile {
  path: string;
  previousPath: string | null;
  status: string;
  additions: number;
  deletions: number;
  /** The file's unified diff; absent for a binary file or one too large for GitHub to show. */
  patch: string | null;
}

export interface GithubPullRequestReview {
  id: number;
  login: string;
  state: 'APPROVED' | 'CHANGES_REQUESTED' | 'COMMENTED' | 'DISMISSED' | 'PENDING';
  submittedAt: string | null;
}

export interface GithubReviewComment {
  id: number;
  path: string;
  line: number | null;
  side: 'LEFT' | 'RIGHT';
  body: string;
  login: string;
  /** Whether the author is the repository's owner, a member or a collaborator; null when GitHub did not say. */
  insider: boolean | null;
  createdAt: string;
}

/** What else happened on a pull request that its timeline names. */
export type GithubTimelineEvent =
  | 'review_requested'
  | 'merged'
  | 'closed'
  | 'reopened'
  | 'ready_for_review'
  | 'convert_to_draft'
  | 'head_ref_force_pushed';

/** How a submitted review reads in a pull request's timeline. */
export const GITHUB_SUBMITTED_REVIEW_STATES = [
  'approved',
  'changes_requested',
  'commented',
  'dismissed',
] as const;
export type GithubSubmittedReviewState = (typeof GITHUB_SUBMITTED_REVIEW_STATES)[number];

/**
 * One entry of a pull request's conversation, oldest first: a comment, a
 * pushed commit, a review, or an event. `id` is unique within the timeline.
 */
export type GithubTimelineItem =
  | {
      kind: 'comment';
      id: string;
      login: string;
      /** As on a line comment: whether the author is part of the repository. */
      insider: boolean | null;
      body: string;
      at: string;
    }
  | { kind: 'commit'; id: string; sha: string; login: string; message: string; at: string }
  | {
      kind: 'review';
      id: string;
      login: string;
      insider: boolean | null;
      state: GithubSubmittedReviewState;
      body: string;
      at: string;
    }
  | {
      kind: 'event';
      id: string;
      login: string;
      event: GithubTimelineEvent;
      /** Who a review was asked of; null for the other events. */
      subject: string | null;
      at: string;
    };

export interface GithubChecks {
  state: GithubCheckState;
  total: number;
  passed: number;
  failed: number;
  pending: number;
  /**
   * The checks that failed on the head, by name, with where to read them
   * and what they said; only the read of one pull request's checks fills it.
   */
  failing?: GithubFailingCheck[];
}

/** One failing check: a check run or a commit status, as GitHub named and summed it up. */
export interface GithubFailingCheck {
  name: string;
  /** Where its log or details are; null when it gave none. */
  url: string | null;
  /** Its one-line result ("2 tests failed"); null when it gave none. */
  title: string | null;
  /** The start of its summary, cut short; null when it gave none. */
  summary: string | null;
}

/**
 * An open pull request read whole in one request: its detail, the paths it
 * touches, its checks on the head commit and its reviews.
 */
export interface GithubOpenPullRequest {
  pull: GithubPullRequestDetail;
  files: GithubPart<string[]>;
  checks: GithubPart<GithubChecks>;
  reviews: GithubPart<GithubPullRequestReview[]>;
}

/**
 * One part of that read: the value, GitHub's refusal, or `past_page` when
 * the part ran longer than the read's page. That one is not a refusal: the
 * caller reads the pull request the long way rather than show part of a list
 * as all of it.
 */
export type GithubPart<T> =
  | { value: T; refusal: null }
  | { value: null; refusal: GithubRefusal }
  | { value: null; refusal: 'past_page' };

/** What submitting a review asks of GitHub, in its own words. */
export type GithubReviewEvent = 'APPROVE' | 'REQUEST_CHANGES' | 'COMMENT';

export interface GithubReviewInput {
  event: GithubReviewEvent;
  body?: string;
  commitId: string;
  comments: { path: string; line: number; side: 'LEFT' | 'RIGHT'; body: string }[];
}

/**
 * What GitHub counts a call against, which is what a rate-limit pause covers:
 * the App's own JWT, the OAuth exchange, an installation (every token minted
 * for it shares one budget), or a person (every token of theirs shares one).
 */
export type GithubBucket =
  | 'app'
  | 'oauth'
  | `installation:${number}`
  | `user:${number}`
  /** A token GitHub has not yet said whose it is, named by a digest of it, never the secret. */
  | `token:${string}`;

/** A token and the budget GitHub counts it against, which only the caller knows. */
export interface GithubCredential {
  token: string;
  bucket: GithubBucket;
  /**
   * Whose answers a read with this credential may share a cache with; the
   * bucket when absent. A person's own token names itself: two tokens of one
   * GitHub account share a budget but not necessarily what they can see.
   */
  cacheScope?: string;
  /** Called when GitHub answers `401`, so a refused credential stops being chosen. */
  onUnauthorized?: () => Promise<void>;
}

export interface GithubPullsPort {
  /** The newest `maxPages` pages of a hundred: a caller that must know of more reads a full window as such. */
  listPullRequests(
    credential: GithubCredential,
    fullName: string,
    state: 'open' | 'closed',
    maxPages: number,
  ): Promise<GithubPullRequestSummary[]>;
  /**
   * The hundred open pull requests of a repository updated last, each with its
   * paths, checks and reviews: one GraphQL request a page, in place of a
   * listing and four requests per pull request.
   */
  listOpenPullRequests(
    credential: GithubCredential,
    fullName: string,
  ): Promise<GithubOpenPullRequest[]>;
  /**
   * A stretch of a repository's open pull requests, oldest first, each with
   * its parts as `listOpenPullRequests` reads them: up to `maxPages` pages
   * from the cursor `after` (null for the start), and the cursor after the
   * last page read, null when the listing ended there.
   */
  walkOpenPullRequests(
    credential: GithubCredential,
    fullName: string,
    after: string | null,
    maxPages: number,
  ): Promise<{ pulls: GithubOpenPullRequest[]; next: string | null }>;
  /** The same through REST, without parts: pages of a hundred from `fromPage` (1-based). */
  walkOpenPullRequestListing(
    credential: GithubCredential,
    fullName: string,
    fromPage: number,
    maxPages: number,
  ): Promise<{ pulls: GithubPullRequestSummary[]; nextPage: number | null }>;
  readPullRequest(
    credential: GithubCredential,
    fullName: string,
    number: number,
  ): Promise<GithubPullRequestDetail>;
  listFiles(
    credential: GithubCredential,
    fullName: string,
    number: number,
  ): Promise<GithubListRead<GithubPullRequestFile>>;
  listReviews(
    credential: GithubCredential,
    fullName: string,
    number: number,
  ): Promise<GithubListRead<GithubPullRequestReview>>;
  listReviewComments(
    credential: GithubCredential,
    fullName: string,
    number: number,
  ): Promise<GithubListRead<GithubReviewComment>>;
  /** The conversation tab: comments, commits, reviews and events, oldest first. */
  listTimeline(
    credential: GithubCredential,
    fullName: string,
    number: number,
  ): Promise<GithubListRead<GithubTimelineItem>>;
  /** Every check on the head; rejects when GitHub did not give them all, never answers with some. */
  readChecks(credential: GithubCredential, fullName: string, sha: string): Promise<GithubChecks>;
  createReview(
    credential: GithubCredential,
    fullName: string,
    number: number,
    review: GithubReviewInput,
  ): Promise<void>;
  createReviewComment(
    credential: GithubCredential,
    fullName: string,
    number: number,
    comment: { commitId: string; path: string; line: number; side: 'LEFT' | 'RIGHT'; body: string },
  ): Promise<void>;
  /** Merges at `sha` only, so a push that lands meanwhile is never merged unseen. */
  merge(
    credential: GithubCredential,
    fullName: string,
    number: number,
    method: MergeMethod,
    sha: string,
  ): Promise<void>;
  /**
   * Turns on GitHub's auto-merge at `sha`, so the pull request merges itself
   * once its required checks and reviews pass. False when GitHub would not:
   * the repository does not allow auto-merge, or nothing is left to wait for.
   */
  enableAutoMerge(
    credential: GithubCredential,
    nodeId: string,
    method: MergeMethod,
    sha: string,
  ): Promise<boolean>;
}
