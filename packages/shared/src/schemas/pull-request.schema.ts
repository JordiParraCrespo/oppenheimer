import { z } from 'zod';
import { timeZoneSchema } from './automation.schema.js';
import { projectIdSchema } from './ids.js';
import { paginationSchema } from './pagination.schema.js';

/**
 * The Pull requests area. Pull requests are GitHub's: a request names one by
 * the installation that reaches it, the repository and its number. The queue
 * is read from the API's stored copy of the watched repositories' open pull
 * requests, kept current from GitHub.
 */

/** Whose pull requests the queue shows: yours and your sessions', review requests, the rest of the watched repositories. */
export const PULL_REQUEST_SCOPES = ['mine', 'requested', 'watching'] as const;
export type PullRequestScope = (typeof PULL_REQUEST_SCOPES)[number];

/** The queues a reader can ask for: every open pull request, or one scope of them. */
export const PULL_REQUEST_QUEUES = ['all', ...PULL_REQUEST_SCOPES] as const;
export type PullRequestQueueName = (typeof PULL_REQUEST_QUEUES)[number];

/** What holds a pull request back from its merge; the console words each. */
export const PULL_REQUEST_MERGE_BLOCKERS = [
  'draft',
  'conflicts',
  'checks_failing',
  'checks_running',
  'checks_unavailable',
  'changes_requested',
  'behind',
  'approval_required',
] as const;
export type PullRequestMergeBlocker = (typeof PULL_REQUEST_MERGE_BLOCKERS)[number];

/** How much reading a change needs, decided by the lane policy. */
export const PULL_REQUEST_LANES = ['deep', 'medium', 'quick'] as const;
export type PullRequestLane = (typeof PULL_REQUEST_LANES)[number];

/**
 * What submitting a review does: comment only, approve and leave the merge to
 * you, approve and merge once the required checks pass, or send it back.
 */
export const REVIEW_VERDICTS = [
  'comment',
  'approve',
  'approve_and_merge',
  'request_changes',
] as const;
export type ReviewVerdict = (typeof REVIEW_VERDICTS)[number];

/** How a pull request's checks stand. `unavailable`: GitHub would not show them, unlike a commit with none. */
export const PULL_REQUEST_CHECK_STATES = [
  'passing',
  'failing',
  'running',
  'none',
  'unavailable',
] as const;
export type PullRequestCheckState = (typeof PULL_REQUEST_CHECK_STATES)[number];

/** Why GitHub did not answer a read: no access, gone, asked to wait, or no answer. */
export const GITHUB_REFUSALS = ['forbidden', 'not_found', 'rate_limited', 'failed'] as const;
export type GithubRefusal = (typeof GITHUB_REFUSALS)[number];

/** What of a repository a read of its pull requests can be refused: all of it, or one part. */
export const PULL_REQUEST_READ_PARTS = [
  'repository',
  'pull_requests',
  'files',
  'checks',
  'reviews',
] as const;
export type PullRequestReadPart = (typeof PULL_REQUEST_READ_PARTS)[number];

export const MERGE_METHODS = ['squash', 'merge', 'rebase'] as const;
export type MergeMethod = (typeof MERGE_METHODS)[number];

/**
 * The analytics ranges: today and the last week, month or quarter, each
 * against the period of the same length before it.
 */
export const PULL_REQUEST_ANALYTICS_RANGES = ['today', 'week', 'month', 'quarter'] as const;
export type PullRequestAnalyticsRange = (typeof PULL_REQUEST_ANALYTICS_RANGES)[number];

export const REVIEW_COMMENT_MAX = 65_000;
/** The longest path of a file that a review's comment names. */
export const REVIEW_COMMENT_PATH_MAX = 4_096;

/** The pull requests a page of `GET /pulls` lists unless it asks for another number. */
export const PULL_REQUESTS_PAGE_SIZE = 25;

/** The most pull requests one page lists. */
export const PULL_REQUESTS_MAX_LIMIT = 100;

/** The longest queue search. */
export const PULL_REQUESTS_QUERY_MAX = 200;

/**
 * `GET /pulls`: one page of the stored queue. Absent, the scope is `all`, the
 * queue the console opens on; a lane narrows the list, never the counts; `q`
 * is text in the title, branch, repository or author, or the number.
 */
export const pullRequestsQuerySchema = paginationSchema.extend({
  scope: z.enum(PULL_REQUEST_QUEUES).default('all'),
  lane: z.enum(PULL_REQUEST_LANES).optional(),
  // A NUL can come in a query string and Postgres refuses it in a text parameter.
  q: z
    .string()
    .transform((value) => value.replaceAll('\u0000', ''))
    .pipe(z.string().trim().max(PULL_REQUESTS_QUERY_MAX))
    .optional(),
  limit: z.coerce
    .number<number>()
    .int()
    .min(1)
    .max(PULL_REQUESTS_MAX_LIMIT)
    .default(PULL_REQUESTS_PAGE_SIZE),
});
export type PullRequestsQueryDto = z.infer<typeof pullRequestsQuerySchema>;

const commentBodySchema = z.string().trim().min(1).max(REVIEW_COMMENT_MAX);

/** A comment on one line of the diff: the side is GitHub's (`RIGHT` is the new file). */
export const reviewLineCommentSchema = z.object({
  path: z.string().min(1).max(REVIEW_COMMENT_PATH_MAX),
  line: z.number().int().positive(),
  side: z.enum(['LEFT', 'RIGHT']).default('RIGHT'),
  body: commentBodySchema,
});
export type ReviewLineCommentDto = z.infer<typeof reviewLineCommentSchema>;

/** A review a bot submits: the verdict, its comment, and the line comments it carries. */
export const submitPullRequestReviewSchema = z
  .object({
    verdict: z.enum(REVIEW_VERDICTS),
    body: z.string().trim().max(REVIEW_COMMENT_MAX).optional(),
    comments: z.array(reviewLineCommentSchema).max(100).default([]),
  })
  // GitHub refuses a review that asks for changes, or only comments, with nothing to say.
  .refine(
    (value) =>
      value.verdict === 'approve' ||
      value.verdict === 'approve_and_merge' ||
      Boolean(value.body) ||
      value.comments.length > 0,
    {
      path: ['body'],
    },
  );
export type SubmitPullRequestReviewDto = z.infer<typeof submitPullRequestReviewSchema>;

/** One line comment a bot posts at once, outside a review. */
export const addPullRequestCommentSchema = reviewLineCommentSchema;
export type AddPullRequestCommentDto = z.infer<typeof addPullRequestCommentSchema>;

/** `POST /pulls/…/merge`. */
export const mergePullRequestSchema = z.object({
  method: z.enum(MERGE_METHODS).default('squash'),
});
export type MergePullRequestDto = z.infer<typeof mergePullRequestSchema>;

/** `PUT /pulls/repositories/…`: watch a repository, or stop. */
export const setRepositoryWatchSchema = z.object({
  watching: z.boolean(),
});
export type SetRepositoryWatchDto = z.infer<typeof setRepositoryWatchSchema>;

/** The repositories a page of `GET /pulls/repositories` lists unless it asks for another number. */
export const REPOSITORIES_PAGE_SIZE = 25;

/** The most repositories one page lists. */
export const REPOSITORIES_MAX_LIMIT = 100;

/** The longest repository search. */
export const REPOSITORIES_QUERY_MAX = 200;

/**
 * `GET /pulls/repositories`: one page of the repositories the installations
 * and the caller's tokens reach, by full name, narrowed to the ones the caller
 * watches (`watching=true`) or does not, and to a search over the full name.
 */
export const findRepositoriesQuerySchema = paginationSchema.extend({
  watching: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional(),
  q: z.string().trim().max(REPOSITORIES_QUERY_MAX).optional(),
  limit: z.coerce
    .number<number>()
    .int()
    .min(1)
    .max(REPOSITORIES_MAX_LIMIT)
    .default(REPOSITORIES_PAGE_SIZE),
});
export type FindRepositoriesQueryDto = z.infer<typeof findRepositoriesQuerySchema>;
export type FindRepositoriesQueryInput = z.input<typeof findRepositoriesQuerySchema>;

/** `GET /pulls/analytics`. */
export const pullRequestAnalyticsQuerySchema = z.object({
  range: z.enum(PULL_REQUEST_ANALYTICS_RANGES).default('month'),
  /** The reader's zone: what `today` starts at, and the day its one bar is. */
  timeZone: timeZoneSchema.default('UTC'),
  /** Only the watched repositories this project holds. */
  projectId: projectIdSchema.optional(),
});
export type PullRequestAnalyticsQueryDto = z.infer<typeof pullRequestAnalyticsQuerySchema>;

/**
 * A CI finding (from Grok Bot's CI investigation): what one failing check on a
 * pull request's head came to, as a record rather than prose. How the failure
 * relates to the change, whether it is a flake, what to do about it, and how
 * sure the one who looked is.
 */
export const CI_FINDING_RELATIONS = ['this_change', 'unrelated', 'unclear'] as const;
export type CiFindingRelation = (typeof CI_FINDING_RELATIONS)[number];

/** `flake`: it passes on a re-run of the same commit; `real`: it fails the same way. */
export const CI_FINDING_FLAKE = ['flake', 'real', 'unsure'] as const;
export type CiFindingFlake = (typeof CI_FINDING_FLAKE)[number];

/** Fix it in this pull request, run it again, fix it where it lives, or ask the person. */
export const CI_FINDING_ACTIONS = ['fix_here', 'rerun', 'fix_elsewhere', 'ask'] as const;
export type CiFindingAction = (typeof CI_FINDING_ACTIONS)[number];

export const CI_FINDING_CONFIDENCE = ['high', 'medium', 'low'] as const;
export type CiFindingConfidence = (typeof CI_FINDING_CONFIDENCE)[number];

/** How long a check's name may be, as GitHub names them. */
export const CI_FINDING_CHECK_MAX = 200;
export const CI_FINDING_ROOT_CAUSE_MAX = 1_000;
/** The action in words: what exactly to change, re-run or ask. */
export const CI_FINDING_NEXT_MAX = 500;
/** At most this many pieces of evidence, each a line of a log, a file and line, a run. */
export const CI_FINDING_EVIDENCE_MAX = 5;
export const CI_FINDING_EVIDENCE_ITEM_MAX = 300;
/** At most this many findings in one record: one per failing check. */
export const CI_FINDINGS_PER_RECORD_MAX = 20;
