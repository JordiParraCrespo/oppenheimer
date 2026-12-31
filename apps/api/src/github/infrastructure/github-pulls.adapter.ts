import { Injectable } from '@nestjs/common';
import type { MergeMethod } from '@oppenheimer/shared';
import {
  GithubRateLimitedError,
  GithubUpstreamFailedError,
} from '../application/github-errors.factory';
import { GithubErrors } from '../domain/github.errors';
import { isRepositoryInsider } from '../domain/github-event-actor.policy';
import type { GithubListRead } from './github-app.port';
import { GithubHttp, type StatusMap } from './github-http.adapter';
import {
  OPEN_PULLS_PAGES,
  OPEN_PULLS_QUERY,
  OPEN_PULLS_WALK_QUERY,
  type OpenPullsBody,
  openPullRequestsOf,
} from './github-open-pulls.util';
import {
  type CheckOutcome,
  checkRunOutcome,
  checksOf,
  commitStatusOutcome,
  fromForkOf,
} from './github-pull-rules.util';
import {
  GITHUB_SUBMITTED_REVIEW_STATES,
  type GithubChecks,
  type GithubCredential,
  type GithubFailingCheck,
  type GithubOpenPullRequest,
  type GithubPullRequestDetail,
  type GithubPullRequestFile,
  type GithubPullRequestReview,
  type GithubPullRequestSummary,
  type GithubPullsPort,
  type GithubReviewComment,
  type GithubReviewInput,
  type GithubSubmittedReviewState,
  type GithubTimelineEvent,
  type GithubTimelineItem,
} from './github-pulls.port';

/** A pull request's files, reviews and comments, a hundred a page. */
const MAX_PAGES = 30;
/** GitHub ends a pull request's files here, with no next page to say there were more. */
const GITHUB_MAX_FILES = 3_000;

/**
 * What GraphQL's `errors` list (it answers `200` either way) says about
 * turning on auto-merge. `UNPROCESSABLE` is the two refusals the caller
 * expects, a repository that does not allow auto-merge and a pull request
 * clean enough to merge now: the approval stands and it waits, so false. A
 * rate limit is `GITHUB_015` like any other (the headers have already paused
 * the bucket), and anything else is GitHub failing the request.
 */
function autoMergeEnabled(errors: readonly { type?: string; message?: string }[]): boolean {
  if (!errors.length) return true;
  const said = errors.map((error) => error.message ?? error.type ?? 'unknown').join('; ');
  if (errors.some((error) => error.type === 'RATE_LIMITED')) {
    throw new GithubRateLimitedError({ upstreamMessage: said });
  }
  if (errors.every((error) => error.type === 'UNPROCESSABLE')) return false;
  throw new GithubUpstreamFailedError({
    detail: 'GitHub did not turn on auto-merge.',
    upstreamMessage: said,
    extensions: { upstreamStatus: 200 },
  });
}

const ENABLE_AUTO_MERGE = `mutation($id: ID!, $method: PullRequestMergeMethod!, $sha: GitObjectID!) {
  enablePullRequestAutoMerge(input: { pullRequestId: $id, mergeMethod: $method, expectedHeadOid: $sha }) {
    clientMutationId
  }
}`;

/** A conversation's timeline, a hundred entries a page: a thousand covers the longest-lived. */
const TIMELINE_PAGES = 10;

/**
 * A head's check runs, and its commit statuses, a hundred a page. Nearly every
 * head is one page of each; ten bounds what one pull request can spend at
 * twenty requests, and a head with more is refused rather than read in part.
 */
const CHECK_PAGES = 10;

interface RawUser {
  login: string;
  type?: string;
}

interface RawPull {
  node_id?: string;
  number: number;
  title: string;
  html_url: string;
  user: RawUser | null;
  draft?: boolean;
  state: 'open' | 'closed';
  merged_at: string | null;
  merged?: boolean;
  head: { ref: string; sha: string; repo?: { id: number } | null };
  base: { ref: string; repo?: { id: number } };
  created_at: string;
  updated_at: string;
  closed_at: string | null;
  requested_reviewers?: RawUser[];
  body?: string | null;
  additions?: number;
  deletions?: number;
  changed_files?: number;
  mergeable?: boolean | null;
  mergeable_state?: string;
}

interface RawFile {
  filename: string;
  previous_filename?: string;
  status: string;
  additions: number;
  deletions: number;
  patch?: string;
}

interface RawReview {
  id: number;
  user: RawUser | null;
  state: GithubPullRequestReview['state'];
  submitted_at?: string | null;
}

interface RawComment {
  id: number;
  path: string;
  line?: number | null;
  original_line?: number | null;
  side?: 'LEFT' | 'RIGHT';
  body: string;
  user: RawUser | null;
  author_association?: string;
  created_at: string;
}

interface RawCheckRun {
  id?: number;
  name?: string;
  status: string;
  conclusion: string | null;
  details_url?: string | null;
  html_url?: string | null;
  output?: { title?: string | null; summary?: string | null } | null;
}

interface RawCommitStatus {
  id?: number;
  state: string;
  context?: string;
  target_url?: string | null;
  description?: string | null;
}

/** How much of a failing check's summary a read keeps. */
const FAILING_SUMMARY_MAX = 600;

/**
 * GitHub's pull request endpoints on the platform `fetch`, like the App adapter
 * beside it. The token is the caller's: an installation token to read, the
 * person's own to comment, review and merge, so what GitHub records is what that
 * person did. Every call goes through {@link GithubHttp}, the one client this
 * module has, counted against the budget the caller names on the credential.
 *
 * **Nothing here logs a token or a response body.**
 */
@Injectable()
export class GithubPullsAdapter implements GithubPullsPort {
  constructor(private readonly http: GithubHttp) {}

  async listPullRequests(
    credential: GithubCredential,
    fullName: string,
    state: 'open' | 'closed',
    maxPages: number,
  ): Promise<GithubPullRequestSummary[]> {
    const raw = await this.paginate<RawPull>(
      `${this.repo(fullName)}/pulls?state=${state}&sort=updated&direction=desc`,
      credential,
      maxPages,
    );
    return raw.items.map(toSummary);
  }

  async listOpenPullRequests(
    credential: GithubCredential,
    fullName: string,
  ): Promise<GithubOpenPullRequest[]> {
    const [owner, name] = fullName.split('/');
    const pulls: GithubOpenPullRequest[] = [];
    let after: string | null = null;
    for (let page = 0; page < OPEN_PULLS_PAGES; page += 1) {
      const { body } = await this.request<OpenPullsBody>(`${this.http.api}/graphql`, {
        credential,
        method: 'POST',
        body: { query: OPEN_PULLS_QUERY, variables: { owner, name, after } },
      });
      const read = openPullRequestsOf(body);
      pulls.push(...read.pulls);
      after = read.next;
      if (!after) break;
    }
    return pulls;
  }

  async walkOpenPullRequests(
    credential: GithubCredential,
    fullName: string,
    after: string | null,
    maxPages: number,
  ): Promise<{ pulls: GithubOpenPullRequest[]; next: string | null }> {
    const [owner, name] = fullName.split('/');
    const pulls: GithubOpenPullRequest[] = [];
    let next = after;
    for (let page = 0; page < maxPages; page += 1) {
      const { body } = await this.request<OpenPullsBody>(`${this.http.api}/graphql`, {
        credential,
        method: 'POST',
        body: { query: OPEN_PULLS_WALK_QUERY, variables: { owner, name, after: next } },
      });
      const read = openPullRequestsOf(body);
      pulls.push(...read.pulls);
      next = read.next;
      if (!next) break;
    }
    return { pulls, next };
  }

  async walkOpenPullRequestListing(
    credential: GithubCredential,
    fullName: string,
    fromPage: number,
    maxPages: number,
  ): Promise<{ pulls: GithubPullRequestSummary[]; nextPage: number | null }> {
    const pulls: GithubPullRequestSummary[] = [];
    for (let page = fromPage; page < fromPage + maxPages; page += 1) {
      const { body, link } = await this.request<RawPull[]>(
        `${this.repo(fullName)}/pulls?state=open&sort=created&direction=asc&per_page=100&page=${page}`,
        { credential, onStatus: { 404: GithubErrors.PULL_REQUEST_NOT_FOUND } },
      );
      pulls.push(...(Array.isArray(body) ? body : []).map(toSummary));
      if (!link?.includes('rel="next"')) return { pulls, nextPage: null };
    }
    return { pulls, nextPage: fromPage + maxPages };
  }

  async readPullRequest(
    credential: GithubCredential,
    fullName: string,
    number: number,
  ): Promise<GithubPullRequestDetail> {
    const { body } = await this.request<RawPull>(`${this.repo(fullName)}/pulls/${number}`, {
      credential,
      onStatus: { 404: GithubErrors.PULL_REQUEST_NOT_FOUND },
    });
    return {
      ...toSummary(body),
      nodeId: body.node_id ?? '',
      body: body.body ?? '',
      additions: body.additions ?? 0,
      deletions: body.deletions ?? 0,
      changedFiles: body.changed_files ?? 0,
      mergeable: body.mergeable ?? null,
      mergeableState: body.mergeable_state ?? 'unknown',
      fromFork: fromForkOf(body.head.repo?.id, body.base.repo?.id),
    };
  }

  async listFiles(
    credential: GithubCredential,
    fullName: string,
    number: number,
  ): Promise<GithubListRead<GithubPullRequestFile>> {
    const raw = await this.paginate<RawFile>(
      `${this.repo(fullName)}/pulls/${number}/files`,
      credential,
      MAX_PAGES,
    );
    return {
      stoppedShort: raw.stoppedShort || raw.items.length >= GITHUB_MAX_FILES,
      items: raw.items.map((file) => ({
        path: file.filename,
        previousPath: file.previous_filename ?? null,
        status: file.status,
        additions: file.additions,
        deletions: file.deletions,
        patch: file.patch ?? null,
      })),
    };
  }

  async listReviews(
    credential: GithubCredential,
    fullName: string,
    number: number,
  ): Promise<GithubListRead<GithubPullRequestReview>> {
    const raw = await this.paginate<RawReview>(
      `${this.repo(fullName)}/pulls/${number}/reviews`,
      credential,
      MAX_PAGES,
    );
    return {
      stoppedShort: raw.stoppedShort,
      items: raw.items.map((review) => ({
        id: review.id,
        login: review.user?.login ?? 'ghost',
        state: review.state,
        submittedAt: review.submitted_at ?? null,
      })),
    };
  }

  async listReviewComments(
    credential: GithubCredential,
    fullName: string,
    number: number,
  ): Promise<GithubListRead<GithubReviewComment>> {
    const raw = await this.paginate<RawComment>(
      `${this.repo(fullName)}/pulls/${number}/comments`,
      credential,
      MAX_PAGES,
    );
    return {
      stoppedShort: raw.stoppedShort,
      items: raw.items.map((comment) => ({
        id: comment.id,
        path: comment.path,
        line: comment.line ?? comment.original_line ?? null,
        side: comment.side ?? 'RIGHT',
        body: comment.body,
        login: comment.user?.login ?? 'ghost',
        insider: isRepositoryInsider(comment.author_association),
        createdAt: comment.created_at,
      })),
    };
  }

  async listTimeline(
    credential: GithubCredential,
    fullName: string,
    number: number,
  ): Promise<GithubListRead<GithubTimelineItem>> {
    const raw = await this.paginate<RawTimelineEntry>(
      `${this.repo(fullName)}/issues/${number}/timeline`,
      credential,
      TIMELINE_PAGES,
    );
    return {
      stoppedShort: raw.stoppedShort,
      items: raw.items
        .map((entry, index) => timelineItemOf(entry, index))
        .filter((item): item is GithubTimelineItem => item !== null),
    };
  }

  /**
   * Check runs and the older commit statuses together: a repository may use
   * either. Every one of both or a refusal, since a failure left on a page
   * nobody read would pass for a head whose checks pass.
   */
  async readChecks(
    credential: GithubCredential,
    fullName: string,
    sha: string,
  ): Promise<GithubChecks> {
    const commit = `${this.repo(fullName)}/commits/${sha}`;
    const [runs, statuses] = await Promise.all([
      this.wholeList<RawCheckRun>(`${commit}/check-runs`, 'check_runs', credential),
      this.wholeList<RawCommitStatus>(`${commit}/status`, 'statuses', credential),
    ]);
    // One pass: each check's outcome, and what a failing one said.
    const read: { outcome: CheckOutcome; failing: GithubFailingCheck }[] = [
      ...runs.map((run) => ({
        outcome: checkRunOutcome(run.status, run.conclusion),
        failing: {
          name: run.name ?? 'check',
          url: run.details_url ?? run.html_url ?? null,
          title: run.output?.title || null,
          summary: run.output?.summary ? run.output.summary.slice(0, FAILING_SUMMARY_MAX) : null,
        },
      })),
      ...statuses.map((status) => ({
        outcome: commitStatusOutcome(status.state),
        failing: {
          name: status.context ?? 'status',
          url: status.target_url ?? null,
          title: status.description || null,
          summary: null,
        },
      })),
    ];
    return {
      ...checksOf(read.map((check) => check.outcome)),
      failing: read.filter((check) => check.outcome === 'failed').map((check) => check.failing),
    };
  }

  async createReview(
    credential: GithubCredential,
    fullName: string,
    number: number,
    review: GithubReviewInput,
  ): Promise<void> {
    await this.request(`${this.repo(fullName)}/pulls/${number}/reviews`, {
      credential,
      method: 'POST',
      body: {
        event: review.event,
        commit_id: review.commitId,
        ...(review.body ? { body: review.body } : {}),
        comments: review.comments.map((comment) => ({
          path: comment.path,
          line: comment.line,
          side: comment.side,
          body: comment.body,
        })),
      },
      onStatus: { 404: GithubErrors.PULL_REQUEST_NOT_FOUND },
    });
  }

  async createReviewComment(
    credential: GithubCredential,
    fullName: string,
    number: number,
    comment: { commitId: string; path: string; line: number; side: 'LEFT' | 'RIGHT'; body: string },
  ): Promise<void> {
    await this.request(`${this.repo(fullName)}/pulls/${number}/comments`, {
      credential,
      method: 'POST',
      body: {
        body: comment.body,
        commit_id: comment.commitId,
        path: comment.path,
        line: comment.line,
        side: comment.side,
      },
      onStatus: { 404: GithubErrors.PULL_REQUEST_NOT_FOUND },
    });
  }

  async merge(
    credential: GithubCredential,
    fullName: string,
    number: number,
    method: MergeMethod,
    sha: string,
  ): Promise<void> {
    await this.request(`${this.repo(fullName)}/pulls/${number}/merge`, {
      credential,
      method: 'PUT',
      body: { merge_method: method, sha },
      onStatus: {
        404: GithubErrors.PULL_REQUEST_NOT_FOUND,
        405: GithubErrors.MERGE_REFUSED,
        409: GithubErrors.MERGE_REFUSED,
        422: GithubErrors.MERGE_REFUSED,
      },
    });
  }

  async enableAutoMerge(
    credential: GithubCredential,
    nodeId: string,
    method: MergeMethod,
    sha: string,
  ): Promise<boolean> {
    if (!nodeId) return false;
    const { body } = await this.request<{
      errors?: { type?: string; message?: string }[];
    }>(`${this.http.api}/graphql`, {
      credential,
      method: 'POST',
      body: {
        query: ENABLE_AUTO_MERGE,
        variables: { id: nodeId, method: method.toUpperCase(), sha },
      },
    });
    return autoMergeEnabled(body.errors ?? []);
  }

  private repo(fullName: string): string {
    const [owner, name] = fullName.split('/');
    return `${this.http.api}/repos/${encodeURIComponent(owner ?? '')}/${encodeURIComponent(name ?? '')}`;
  }

  private paginate<T>(
    url: string,
    credential: GithubCredential,
    maxPages: number,
  ): Promise<GithubListRead<T>> {
    return this.http.paginate<T>(
      url,
      {
        bucket: credential.bucket,
        token: credential.token,
        onUnauthorized: credential.onUnauthorized,
        onStatus: { 404: GithubErrors.PULL_REQUEST_NOT_FOUND },
        unauthorized: GithubErrors.USER_NOT_CONNECTED,
      },
      (body) => (Array.isArray(body) ? (body as T[]) : []),
      maxPages,
    );
  }

  /** A list GitHub wraps in an object under `key`, beside its `total_count`. */
  private wholeList<T extends { id?: number }>(
    url: string,
    key: string,
    credential: GithubCredential,
  ): Promise<T[]> {
    return this.http.paginateWhole<T>(
      url,
      {
        bucket: credential.bucket,
        token: credential.token,
        onUnauthorized: credential.onUnauthorized,
        unauthorized: GithubErrors.USER_NOT_CONNECTED,
      },
      (body) => {
        const page = body as { total_count?: number; [list: string]: unknown } | null;
        return { items: page?.[key] as T[] | undefined, total: page?.total_count };
      },
      CHECK_PAGES,
    );
  }

  /** A `401` here is the person's grant (or the installation token) GitHub no longer accepts. */
  private request<T>(
    url: string,
    options: {
      credential: GithubCredential;
      method?: string;
      body?: unknown;
      onStatus?: StatusMap;
    },
  ): Promise<{ body: T; link: string | null }> {
    return this.http.request<T>(url, {
      bucket: options.credential.bucket,
      token: options.credential.token,
      onUnauthorized: options.credential.onUnauthorized,
      method: options.method,
      body: options.body,
      onStatus: options.onStatus,
      unauthorized: GithubErrors.USER_NOT_CONNECTED,
    });
  }
}

function toSummary(pull: RawPull): GithubPullRequestSummary {
  return {
    number: pull.number,
    title: pull.title,
    htmlUrl: pull.html_url,
    authorLogin: pull.user?.login ?? 'ghost',
    authorIsBot: pull.user?.type === 'Bot',
    draft: Boolean(pull.draft),
    state: pull.state,
    merged: Boolean(pull.merged_at) || Boolean(pull.merged),
    headRef: pull.head.ref,
    headSha: pull.head.sha,
    baseRef: pull.base.ref,
    createdAt: pull.created_at,
    updatedAt: pull.updated_at,
    closedAt: pull.closed_at,
    mergedAt: pull.merged_at,
    requestedReviewers: (pull.requested_reviewers ?? []).map((user) => user.login),
  };
}

/** An entry of `GET /repos/{owner}/{repo}/issues/{number}/timeline`, as far as this module reads it. */
export interface RawTimelineEntry {
  event?: string;
  id?: number;
  node_id?: string;
  user?: { login: string } | null;
  actor?: { login: string } | null;
  body?: string | null;
  created_at?: string;
  submitted_at?: string;
  state?: string;
  sha?: string;
  message?: string;
  author?: { name?: string; date?: string } | null;
  requested_reviewer?: { login: string } | null;
  requested_team?: { name: string } | null;
  author_association?: string;
}

const EVENTS = new Set<GithubTimelineEvent>([
  'review_requested',
  'merged',
  'closed',
  'reopened',
  'ready_for_review',
  'convert_to_draft',
  'head_ref_force_pushed',
]);

const REVIEW_STATES = new Set<string>(GITHUB_SUBMITTED_REVIEW_STATES);

/**
 * One timeline entry in this module's vocabulary, or null for one the console
 * does not show (labels, mentions, cross-references, a pending review…).
 * `index` keeps an event's id unique when GitHub gives it none.
 */
export function timelineItemOf(entry: RawTimelineEntry, index: number): GithubTimelineItem | null {
  const login = entry.user?.login ?? entry.actor?.login ?? 'ghost';
  switch (entry.event) {
    case 'commented':
      return {
        kind: 'comment',
        id: `comment:${entry.id ?? index}`,
        login,
        insider: isRepositoryInsider(entry.author_association),
        body: entry.body ?? '',
        at: entry.created_at ?? '',
      };
    case 'committed':
      if (!entry.sha) return null;
      return {
        kind: 'commit',
        id: `commit:${entry.sha}`,
        sha: entry.sha,
        login: entry.author?.name ?? 'ghost',
        message: entry.message ?? '',
        at: entry.author?.date ?? '',
      };
    case 'reviewed': {
      const state = entry.state?.toLowerCase() ?? '';
      if (!REVIEW_STATES.has(state)) return null;
      return {
        kind: 'review',
        id: `review:${entry.id ?? index}`,
        login,
        insider: isRepositoryInsider(entry.author_association),
        state: state as GithubSubmittedReviewState,
        body: entry.body ?? '',
        at: entry.submitted_at ?? entry.created_at ?? '',
      };
    }
    default: {
      const event = entry.event as GithubTimelineEvent | undefined;
      if (!event || !EVENTS.has(event)) return null;
      return {
        kind: 'event',
        id: `${event}:${entry.id ?? index}`,
        login,
        event,
        subject: entry.requested_reviewer?.login ?? entry.requested_team?.name ?? null,
        at: entry.created_at ?? '',
      };
    }
  }
}
