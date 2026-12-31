import {
  PULL_REQUEST_LANES,
  PULL_REQUEST_MERGE_BLOCKERS,
  PULL_REQUEST_SCOPES,
} from '@oppenheimer/shared';
import { instantSchema, uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';
import { pageSchema } from '../common/index.js';
import { ciFindingResponseSchema } from './ci-finding.response.schema.js';

const PULL_REQUEST_STATES = ['open', 'merged', 'closed'] as const;

const ACTIVITY_KINDS = ['comment', 'commit', 'review', 'event'] as const;

const REVIEW_STATES = ['approved', 'changes_requested', 'commented', 'dismissed'] as const;

const REVIEWER_STATES = ['approved', 'changes_requested', 'commented', 'requested'] as const;

const GATES = ['checks', 'conflicts', 'merge'] as const;

const ACTIVITY_EVENTS = [
  'review_requested',
  'merged',
  'closed',
  'reopened',
  'ready_for_review',
  'convert_to_draft',
  'head_ref_force_pushed',
] as const;

const LANE_REASONS = [
  'risky_path',
  'large_change',
  'docs_tests_config',
  'small_change',
  'medium_change',
  'files_unread',
] as const;

const CHECK_STATES = ['passing', 'failing', 'running', 'none', 'unavailable'] as const;

const REFUSALS = ['forbidden', 'not_found', 'rate_limited', 'failed'] as const;

const GATE_STATES = ['done', 'failed', 'pending'] as const;

const READ_GAPS = ['repository', 'pull_requests', 'files', 'checks', 'reviews'] as const;

/** Why the lane policy put a pull request where it is; the console words it. */
export const pullRequestLaneReasonSchema = z
  .object({
    code: z.enum(LANE_REASONS),
    path: z
      .string()
      .optional()
      .meta({ description: 'The risky directory, for `risky_path`.', example: 'auth/' }),
    lines: z
      .number()
      .optional()
      .meta({ description: 'Changed lines, additions and deletions together.' }),
    files: z.number().optional(),
  })
  .meta({ id: 'PullRequestLaneReasonDto' });

/** One row of the queue. */
export const pullRequestRowSchema = z
  .object({
    installationId: uuidSchema.nullable().meta({
      description:
        'The installation that reaches the repository; null for one read through your own GitHub tokens.',
    }),
    githubRepoId: z.number(),
    repository: z.string().meta({ example: 'acme-labs/xrp-mobile' }),
    number: z.number(),
    title: z.string(),
    author: z.string().meta({ description: 'A GitHub login.' }),
    authorKind: z
      .enum(['session', 'person'])
      .meta({ description: 'A session’s when its branch is one a session pushed.' }),
    headRef: z.string().meta({ example: 'oppenheimer/keychain-tokens' }),
    headSha: z.string().meta({
      description:
        'The head commit this read saw. A merge that names it is refused once newer commits land; a new push is a new wait in the Inbox.',
    }),
    scope: z.enum(PULL_REQUEST_SCOPES),
    lane: z.enum(PULL_REQUEST_LANES),
    laneReason: pullRequestLaneReasonSchema,
    additions: z.number(),
    deletions: z.number(),
    checks: z.enum(CHECK_STATES).meta({
      description: '`unavailable`: GitHub would not show them, and `checksRefusal` says why.',
    }),
    checksRefusal: z
      .enum(REFUSALS)
      .nullable()
      .meta({ description: 'Why `checks` is `unavailable`; null when GitHub showed them.' }),
    unread: z.array(z.enum(['files', 'reviews'])).meta({
      description:
        'What GitHub did not give on this read: unread files make the lane size-only, unread reviews leave the review gate pending.',
    }),
    mergeable: z.boolean().meta({
      description: 'False on a conflict with the base; true while GitHub is still computing it.',
    }),
    blocker: z
      .enum(PULL_REQUEST_MERGE_BLOCKERS)
      .nullable()
      .meta({ description: 'What holds it, or null when it can merge.' }),
    waitingSeconds: z.number().meta({ description: 'Seconds since it was opened.' }),
    draft: z.boolean(),
    htmlUrl: z.string().meta({ example: 'https://github.com/acme-labs/xrp-mobile/pull/12' }),
  })
  .meta({ id: 'PullRequestRowDto' });

export const pullRequestScopeCountsSchema = z
  .object({
    all: z.number().meta({ description: 'Every open pull request, whatever its scope.' }),
    mine: z.number(),
    requested: z.number(),
    watching: z.number(),
  })
  .meta({ id: 'PullRequestScopeCountsDto' });

export const pullRequestLaneCountsSchema = z
  .object({
    deep: z.number(),
    medium: z.number(),
    quick: z.number(),
  })
  .meta({ id: 'PullRequestLaneCountsDto' });

/**
 * Something GitHub did not give on this read: what, and the refusal it gave.
 *
 * It names no repository. Nothing shows one — the notice is one line about
 * what GitHub did, not a list — and the period's numbers are kept in the
 * browser's storage, where a private repository's name does not belong
 * (`frontend-consumer`'s `persistence.ts`).
 */
export const unreadableRepositorySchema = z
  .object({
    what: z.enum(READ_GAPS).meta({
      description:
        '`repository`: its pull requests could not be listed; `pull_requests`: some could not be read; the rest: that part of some of them.',
    }),
    refusal: z
      .enum(REFUSALS)
      .meta({ description: 'The refusal GitHub gave: no access, gone, wait, or no answer.' }),
  })
  .meta({ id: 'UnreadableRepositoryDto' });

/** Where the page is in the pull requests the filter keeps. */
export const pullRequestQueuePageMetaSchema = z
  .object({
    total: z
      .number()
      .meta({ description: 'Pull requests the scope, lane and search keep, across every page.' }),
    page: z.number().meta({ example: 1 }),
    limit: z.number().meta({ example: 25 }),
    totalPages: z.number().meta({ example: 2 }),
  })
  .meta({ id: 'PullRequestQueuePageMetaDto' });

/**
 * `GET /pulls`: one page of one scope's queue, with what the header and the
 * scope and lane controls count, and how fresh the stored copy is.
 */
export const pullRequestQueueResponseSchema = pageSchema(
  pullRequestRowSchema,
  pullRequestQueuePageMetaSchema,
)
  .extend({
    scopes: pullRequestScopeCountsSchema.meta({
      description: 'Every scope under the search, whatever the page asks for.',
    }),
    lanes: pullRequestLaneCountsSchema.meta({
      description:
        'Within the scope asked for, under the search, whatever lane the page narrows to.',
    }),
    readyToMerge: z.number().meta({ description: 'In the scope asked for, nothing holds them.' }),
    withConflicts: z.number(),
    oldestWaitingSeconds: z.number().nullable().optional().meta({
      description:
        'Seconds since the oldest open pull request in the scope asked for was opened; null when it has none.',
    }),
    viewerLogin: z.string().nullable().optional().meta({
      description:
        'The caller’s GitHub login; null until they connect GitHub, and nothing is done in their name.',
    }),
    unreadable: z.array(unreadableRepositorySchema).meta({
      description: 'What GitHub did not give on the reads behind the stored pull requests.',
    }),
    syncing: z.boolean().meta({
      description:
        'A watched repository has not been read from GitHub whole yet, so its pull requests may be missing: not an empty queue. Ask again while this is true.',
    }),
    syncedAt: instantSchema.nullable().meta({
      description:
        'When the least recently read of the watched repositories was last read from GitHub whole; null while one is syncing or none is watched.',
    }),
  })
  .meta({ id: 'PullRequestQueueResponseDto' });

export const pullRequestGateSchema = z
  .object({
    id: z.enum(GATES),
    state: z.enum(GATE_STATES),
  })
  .meta({ id: 'PullRequestGateDto' });

/** One check that failed on the head, as GitHub named it and summed it up. */
export const pullRequestFailingCheckSchema = z
  .object({
    name: z.string().meta({ description: 'The check run’s name, or the commit status’s context.' }),
    url: z
      .string()
      .nullable()
      .meta({ description: 'Where its log or details are. Null when GitHub gave none.' }),
    title: z
      .string()
      .nullable()
      .meta({ description: 'Its one-line result. Null when GitHub gave none.' }),
    summary: z.string().nullable().meta({
      description: 'The start of its summary. Null when GitHub gave none, and for a commit status.',
    }),
  })
  .meta({ id: 'PullRequestFailingCheckDto' });

export const pullRequestChecksSchema = z
  .object({
    state: z.enum(CHECK_STATES),
    total: z.number(),
    passed: z.number(),
    failed: z.number(),
    pending: z.number(),
    failing: z.array(pullRequestFailingCheckSchema).meta({
      description: 'The checks that failed on the head; empty when none did or they were not read.',
    }),
  })
  .meta({ id: 'PullRequestChecksDto' });

export const pullRequestReviewerSchema = z
  .object({
    login: z.string(),
    state: z.enum(REVIEWER_STATES),
  })
  .meta({ id: 'PullRequestReviewerDto' });

/** `GET /pulls/…`: the briefing. */
export const pullRequestDetailResponseSchema = pullRequestRowSchema
  .extend({
    body: z.string().meta({ description: 'The description, as written (Markdown).' }),
    baseRef: z.string(),
    fromFork: z.boolean().meta({
      description:
        'Whether the head branch is in another repository (a fork), which a session cannot check out yet.',
    }),
    state: z.enum(PULL_REQUEST_STATES),
    changedFiles: z.number(),
    folders: z
      .array(z.string())
      .meta({ description: 'The top-level directories it touches, most files first.' }),
    checkCounts: pullRequestChecksSchema,
    ciFindings: z.array(ciFindingResponseSchema).meta({
      description:
        'What the failing checks on the head came to, one per check that was looked into; empty when none was.',
    }),
    gates: z.array(pullRequestGateSchema),
    reviewers: z.array(pullRequestReviewerSchema),
    viewerLogin: z
      .string()
      .nullable()
      .optional()
      .meta({ description: 'The caller’s GitHub login; null until they connect GitHub.' }),
  })
  .meta({ id: 'PullRequestDetailResponseDto' });

export const pullRequestFileSchema = z
  .object({
    path: z.string(),
    previousPath: z
      .string()
      .nullable()
      .optional()
      .meta({ description: 'Where the file was before a rename; null when it was not renamed.' }),
    status: z.string().meta({ example: 'modified' }),
    additions: z.number(),
    deletions: z.number(),
    patch: z.string().nullable().optional().meta({
      description: 'The unified diff; null for a binary file or one GitHub will not show.',
    }),
  })
  .meta({ id: 'PullRequestFileDto' });

export const pullRequestCommentSchema = z
  .object({
    id: z.number(),
    path: z.string(),
    line: z.number().nullable().optional().meta({
      description:
        'The line it is on; null when GitHub gave none, as for a comment on a whole file.',
    }),
    side: z.enum(['LEFT', 'RIGHT']),
    body: z.string(),
    author: z.string(),
    authorIsInsider: z.boolean().nullable().optional().meta({
      description:
        'Whether the author is the repository’s owner, a member or a collaborator (false: anyone else); null when GitHub did not say.',
    }),
    createdAt: instantSchema,
  })
  .meta({ id: 'PullRequestCommentDto' });

/**
 * One entry of a pull request's conversation, oldest first. `kind` says which
 * fields carry it: a `comment` and a `review` have a `body`, a `review` its
 * `state`, a `commit` its `sha` and its message as `body`, an `event` its
 * `event` and, for a review request, the `subject` it was asked of.
 */
export const pullRequestActivityItemSchema = z
  .object({
    id: z.string().meta({ example: 'comment:1874' }),
    kind: z.enum(ACTIVITY_KINDS),
    author: z.string().meta({ description: 'A GitHub login; a commit’s author name.' }),
    authorIsInsider: z.boolean().nullable().optional().meta({
      description:
        'For a comment or a review: whether its author is the repository’s owner, a member or a collaborator (false: anyone else); null when GitHub did not say or for a commit or event.',
    }),
    at: instantSchema,
    body: z
      .string()
      .nullable()
      .optional()
      .meta({ description: 'Markdown, or a commit message. Null for an event.' }),
    state: z
      .enum(REVIEW_STATES)
      .nullable()
      .optional()
      .meta({ description: 'A review’s verdict; null for anything else.' }),
    sha: z
      .string()
      .nullable()
      .optional()
      .meta({ description: 'A commit’s hash; null for anything else.' }),
    event: z
      .enum(ACTIVITY_EVENTS)
      .nullable()
      .optional()
      .meta({ description: 'What happened, for an event; null for anything else.' }),
    subject: z
      .string()
      .nullable()
      .optional()
      .meta({ description: 'Who a review was asked of; null for anything else.' }),
  })
  .meta({ id: 'PullRequestActivityItemDto' });

export const watchedRepositorySchema = z
  .object({
    installationId: uuidSchema.nullable().meta({
      description:
        'The installation that reaches the repository; null for one read through your own GitHub tokens.',
    }),
    githubRepoId: z.number(),
    fullName: z.string().meta({ example: 'acme-labs/xrp-mobile' }),
    private: z.boolean(),
    watching: z.boolean().meta({ description: 'Not watched until the caller switches it on.' }),
  })
  .meta({ id: 'WatchedRepositoryDto' });

/** Where the page is in the repositories the filter keeps. */
export const watchedRepositoryPageMetaSchema = z
  .object({
    total: z.number().meta({ description: 'Repositories the filter keeps, across every page.' }),
    page: z.number().meta({ example: 1 }),
    limit: z.number().meta({ example: 25 }),
    totalPages: z.number().meta({ example: 2 }),
  })
  .meta({ id: 'WatchedRepositoryPageMetaDto' });

/** `GET /pulls/repositories`: one page of the repositories, by full name. */
export const watchedRepositoryPageSchema = pageSchema(
  watchedRepositorySchema,
  watchedRepositoryPageMetaSchema,
).meta({ id: 'WatchedRepositoryPageDto' });
