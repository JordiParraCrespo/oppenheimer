import { AppError } from '@oppenheimer/backend-core';
import type { GithubRefusal } from '@oppenheimer/shared';
import {
  GithubPullRequestNotFoundError,
  GithubRateLimitedError,
  GithubUpstreamFailedError,
} from '../application/github-errors.factory';
import {
  checkRunOutcome,
  checksOf,
  commitStatusOutcome,
  fromForkOf,
} from './github-pull-rules.util';
import type {
  GithubChecks,
  GithubOpenPullRequest,
  GithubPart,
  GithubPullRequestReview,
} from './github-pulls.port';

/** A page of open pull requests: fifty keeps one answer well inside GitHub's ten seconds. */
export const OPEN_PULLS_PAGE = 50;
/** Two pages, the hundred newest, which is what the REST listing's one page gave. */
export const OPEN_PULLS_PAGES = 2;

/**
 * The queue's whole read of one repository. Each connection asks one page;
 * a pull request with more files, reviews or checks than that says so
 * (`hasNextPage`) and is read the long way instead.
 *
 * Cost: GitHub prices a query by the connections it asks for, so this is
 * about three of the installation's 5,000 GraphQL points an hour, against
 * one REST request for the listing and four per pull request before.
 */
function openPullsQuery(orderBy: string): string {
  return `query($owner: String!, $name: String!, $after: String) {
  repository(owner: $owner, name: $name) {
    pullRequests(first: ${OPEN_PULLS_PAGE}, after: $after, states: OPEN, orderBy: ${orderBy}) {
      pageInfo { hasNextPage endCursor }
      nodes {
        id number title url body isDraft state merged mergedAt closedAt createdAt updatedAt
        author { __typename login }
        headRefName headRefOid baseRefName
        headRepository { id }
        baseRepository { id }
        additions deletions changedFiles mergeable mergeStateStatus
        reviewRequests(first: 50) { nodes { requestedReviewer { __typename ... on User { login } } } }
        files(first: 100) { pageInfo { hasNextPage } nodes { path } }
        reviews(first: 100) { pageInfo { hasNextPage } nodes { databaseId state submittedAt author { login } } }
        commits(last: 1) {
          nodes {
            commit {
              statusCheckRollup {
                contexts(first: 100) {
                  pageInfo { hasNextPage }
                  nodes {
                    __typename
                    ... on CheckRun { status conclusion }
                    ... on StatusContext { state }
                  }
                }
              }
            }
          }
        }
      }
    }
  }
}`;
}

/** Newest update first: what a view of the open pull requests reads, the first pages of it. */
export const OPEN_PULLS_QUERY = openPullsQuery('{ field: UPDATED_AT, direction: DESC }');

/**
 * Oldest first, for the stored queue's walk over every open pull request. A
 * walk can take more than one pass, resuming at a cursor, so its order must
 * not move under it: a pull request updated mid-walk would jump ahead of the
 * cursor in update order and be missed, and then removed as no longer listed.
 */
export const OPEN_PULLS_WALK_QUERY = openPullsQuery('{ field: CREATED_AT, direction: ASC }');

interface Page<T> {
  pageInfo?: { hasNextPage?: boolean };
  nodes?: (T | null)[] | null;
}

interface RawGraphPull {
  id: string;
  number: number;
  title: string;
  url: string;
  body: string | null;
  isDraft: boolean;
  state: 'OPEN' | 'CLOSED' | 'MERGED';
  merged: boolean;
  mergedAt: string | null;
  closedAt: string | null;
  createdAt: string;
  updatedAt: string;
  author: { __typename?: string; login: string } | null;
  headRefName: string;
  headRefOid: string;
  baseRefName: string;
  headRepository: { id: string } | null;
  baseRepository: { id: string } | null;
  additions: number;
  deletions: number;
  changedFiles: number;
  mergeable: 'MERGEABLE' | 'CONFLICTING' | 'UNKNOWN';
  mergeStateStatus: string;
  reviewRequests: Page<{
    requestedReviewer: { __typename?: string; login?: string } | null;
  }> | null;
  files: Page<{ path: string }> | null;
  reviews: Page<{
    databaseId: number | null;
    state: GithubPullRequestReview['state'];
    submittedAt: string | null;
    author: { login: string } | null;
  }> | null;
  commits: Page<{
    commit: {
      statusCheckRollup: {
        contexts: Page<{
          __typename?: string;
          status?: string;
          conclusion?: string | null;
          state?: string;
        }>;
      } | null;
    };
  }> | null;
}

export interface GraphError {
  type?: string;
  message?: string;
  path?: (string | number)[];
}

export interface OpenPullsBody {
  data?: {
    repository: {
      pullRequests: {
        pageInfo: { hasNextPage: boolean; endCursor: string | null };
        nodes: (RawGraphPull | null)[];
      };
    } | null;
  } | null;
  errors?: GraphError[];
}

/**
 * One page of the answer in this module's vocabulary, and the cursor to the
 * next one. GraphQL answers `200` with an `errors` list either way: an error
 * that names a part of one pull request (`…nodes.3.files`) costs that part.
 * Anything else fails the read: one that leaves no repository as the REST
 * listing's refusal did, and one this cannot place (a pull request GitHub
 * nulled whole, a path of another shape) as GitHub failing, so the caller
 * falls back rather than drop a pull request without a word.
 */
export function openPullRequestsOf(body: OpenPullsBody): {
  pulls: GithubOpenPullRequest[];
  next: string | null;
} {
  const errors = body.errors ?? [];
  const connection = body.data?.repository?.pullRequests;
  if (!connection) throw refusedRead(errors);
  const refusals = partRefusals(errors);
  const pulls = connection.nodes.map((raw, index) => {
    if (!raw) throw unplaced(`pull request ${index} came back empty`, errors);
    return openPullRequestOf(raw, refusals.get(index) ?? new Map());
  });
  return {
    pulls,
    next: connection.pageInfo.hasNextPage ? connection.pageInfo.endCursor : null,
  };
}

type PartName = 'files' | 'reviews' | 'commits';
const PARTS = new Set<unknown>(['files', 'reviews', 'commits']);

/**
 * Which part of which pull request each error names, and GitHub's refusal for
 * it. The place is read from the path itself, the index after `nodes` and the
 * field after that, never from a fixed prefix; an error placed nowhere fails
 * the read.
 */
function partRefusals(errors: GraphError[]): Map<number, Map<PartName, GithubRefusal>> {
  const byPull = new Map<number, Map<PartName, GithubRefusal>>();
  for (const error of errors) {
    const path = error.path ?? [];
    const at = path.indexOf('nodes');
    const index = at < 0 ? undefined : path[at + 1];
    const part = at < 0 ? undefined : path[at + 2];
    if (typeof index !== 'number' || !PARTS.has(part)) {
      throw unplaced(`an error at ${path.join('.') || 'no path'}`, errors);
    }
    const parts = byPull.get(index) ?? new Map<PartName, GithubRefusal>();
    parts.set(part as PartName, refusalOfType(error.type));
    byPull.set(index, parts);
  }
  return byPull;
}

function openPullRequestOf(
  raw: RawGraphPull,
  refused: Map<PartName, GithubRefusal>,
): GithubOpenPullRequest {
  return {
    pull: {
      number: raw.number,
      title: raw.title,
      htmlUrl: raw.url,
      authorLogin: loginOf(raw.author),
      authorIsBot: raw.author?.__typename === 'Bot',
      draft: raw.isDraft,
      state: raw.state === 'OPEN' ? 'open' : 'closed',
      merged: raw.merged,
      headRef: raw.headRefName,
      headSha: raw.headRefOid,
      baseRef: raw.baseRefName,
      createdAt: raw.createdAt,
      updatedAt: raw.updatedAt,
      closedAt: raw.closedAt,
      mergedAt: raw.mergedAt,
      // Teams are left out, as the REST listing's `requested_reviewers` leaves them.
      requestedReviewers: (raw.reviewRequests?.nodes ?? []).flatMap((request) =>
        request?.requestedReviewer?.__typename === 'User' && request.requestedReviewer.login
          ? [request.requestedReviewer.login]
          : [],
      ),
      nodeId: raw.id,
      body: raw.body ?? '',
      additions: raw.additions,
      deletions: raw.deletions,
      changedFiles: raw.changedFiles,
      mergeable: mergeableOf(raw.mergeable),
      // GitHub's REST `mergeable_state` is this enum in lower case.
      mergeableState: raw.mergeStateStatus.toLowerCase(),
      fromFork: fromForkOf(raw.headRepository?.id, raw.baseRepository?.id),
    },
    files: partOf(refused.get('files'), raw.files, (nodes) => nodes.map((file) => file.path)),
    reviews: partOf(refused.get('reviews'), raw.reviews, (nodes) =>
      nodes.map((review) => ({
        id: review.databaseId ?? 0,
        login: review.author?.login ?? 'ghost',
        state: review.state,
        submittedAt: review.submittedAt,
      })),
    ),
    checks: checksPartOf(refused.get('commits'), raw.commits),
  };
}

function partOf<TNode, T>(
  refusal: GithubRefusal | undefined,
  page: Page<TNode> | null,
  map: (nodes: TNode[]) => T,
): GithubPart<T> {
  if (refusal) return { value: null, refusal };
  if (!page) return { value: null, refusal: 'failed' };
  if (page.pageInfo?.hasNextPage) return { value: null, refusal: 'past_page' };
  return { value: map(present(page.nodes)), refusal: null };
}

/**
 * Check runs and the older commit statuses together, as the REST read
 * counted them: a repository may use either, and the rollup lists both.
 */
function checksPartOf(
  refusal: GithubRefusal | undefined,
  commits: RawGraphPull['commits'],
): GithubPart<GithubChecks> {
  if (refusal) return { value: null, refusal };
  if (!commits) return { value: null, refusal: 'failed' };
  const contexts = present(commits.nodes)[0]?.commit.statusCheckRollup?.contexts;
  if (contexts?.pageInfo?.hasNextPage) return { value: null, refusal: 'past_page' };
  return {
    value: checksOf(
      present(contexts?.nodes).map((context) =>
        context.__typename === 'CheckRun'
          ? checkRunOutcome(context.status ?? '', context.conclusion)
          : commitStatusOutcome(context.state ?? ''),
      ),
    ),
    refusal: null,
  };
}

/** GraphQL names a bot without the `[bot]` REST gives it; the rest of the module reads REST's. */
function loginOf(author: RawGraphPull['author']): string {
  if (!author) return 'ghost';
  return author.__typename === 'Bot' ? `${author.login}[bot]` : author.login;
}

function present<T>(nodes: (T | null)[] | null | undefined): T[] {
  return (nodes ?? []).filter((node): node is T => node !== null);
}

function refusalOfType(type: string | undefined): GithubRefusal {
  if (type === 'FORBIDDEN') return 'forbidden';
  if (type === 'NOT_FOUND') return 'not_found';
  if (type === 'RATE_LIMITED') return 'rate_limited';
  return 'failed';
}

/** An answer with something this read cannot place: GitHub failing, so the caller falls back. */
function unplaced(what: string, errors: GraphError[]): AppError {
  if (errors.some((error) => error.type === 'RATE_LIMITED')) {
    return new GithubRateLimitedError({ upstreamMessage: describe(errors) });
  }
  return new GithubUpstreamFailedError({
    detail: `GitHub answered the open pull requests with ${what}.`,
    upstreamMessage: describe(errors),
    extensions: { upstreamStatus: 200 },
  });
}

function describe(errors: GraphError[]): string {
  return errors.map((error) => error.message ?? error.type ?? 'unknown').join('; ') || 'no error';
}

/** A read that came back with no repository, in the codes the REST listing's refusals had. */
function refusedRead(errors: GraphError[]): AppError {
  const refused = {
    detail: 'GitHub answered with no repository.',
    upstreamMessage: errors.length > 0 ? describe(errors) : undefined,
  };
  const types = errors.map((error) => error.type);
  if (types.includes('RATE_LIMITED')) return new GithubRateLimitedError(refused);
  if (types.includes('NOT_FOUND')) {
    return new GithubPullRequestNotFoundError({
      ...refused,
      extensions: { upstreamStatus: 404 },
    });
  }
  return new GithubUpstreamFailedError({
    ...refused,
    extensions: { upstreamStatus: types.includes('FORBIDDEN') ? 403 : 200 },
  });
}

/** As REST answers it: null while GitHub is still computing it. */
function mergeableOf(state: string): boolean | null {
  if (state === 'MERGEABLE') return true;
  return state === 'CONFLICTING' ? false : null;
}
