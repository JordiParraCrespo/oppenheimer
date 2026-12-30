import {
  pullRequestActivityItemSchema,
  pullRequestChecksSchema,
  pullRequestCommentSchema,
  pullRequestDetailResponseSchema,
  pullRequestFailingCheckSchema,
  pullRequestFileSchema,
  pullRequestGateSchema,
  pullRequestLaneCountsSchema,
  pullRequestLaneReasonSchema,
  pullRequestQueuePageMetaSchema,
  pullRequestQueueResponseSchema,
  pullRequestReviewerSchema,
  pullRequestRowSchema,
  pullRequestScopeCountsSchema,
  unreadableRepositorySchema,
  watchedRepositoryPageMetaSchema,
  watchedRepositoryPageSchema,
  watchedRepositorySchema,
} from '@oppenheimer/api-contracts/pull-requests';
import { createZodDto } from 'nestjs-zod';

/** Why the lane policy put a pull request where it is; the console words it. */
export class PullRequestLaneReasonDto extends createZodDto(pullRequestLaneReasonSchema) {}

/** One row of the queue. */
export class PullRequestRowDto extends createZodDto(pullRequestRowSchema) {}

export class PullRequestScopeCountsDto extends createZodDto(pullRequestScopeCountsSchema) {}

export class PullRequestLaneCountsDto extends createZodDto(pullRequestLaneCountsSchema) {}

/**
 * Something GitHub did not give on this read: what, and the refusal it gave.
 *
 * It names no repository. Nothing shows one — the notice is one line about
 * what GitHub did, not a list — and the period's numbers are kept in the
 * browser's storage, where a private repository's name does not belong
 * (`frontend-consumer`'s `persistence.ts`).
 */
export class UnreadableRepositoryDto extends createZodDto(unreadableRepositorySchema) {}

/** Where the page is in the pull requests the filter keeps. */
export class PullRequestQueuePageMetaDto extends createZodDto(pullRequestQueuePageMetaSchema) {}

/**
 * `GET /pulls`: one page of one scope's queue, with what the header and the
 * scope and lane controls count, and how fresh the stored copy is.
 */
export class PullRequestQueueResponseDto extends createZodDto(pullRequestQueueResponseSchema) {}

export class PullRequestGateDto extends createZodDto(pullRequestGateSchema) {}

/** One check that failed on the head, as GitHub named it and summed it up. */
export class PullRequestFailingCheckDto extends createZodDto(pullRequestFailingCheckSchema) {}

export class PullRequestChecksDto extends createZodDto(pullRequestChecksSchema) {}

export class PullRequestReviewerDto extends createZodDto(pullRequestReviewerSchema) {}

/** `GET /pulls/…`: the briefing. */
export class PullRequestDetailResponseDto extends createZodDto(pullRequestDetailResponseSchema) {}

export class PullRequestFileDto extends createZodDto(pullRequestFileSchema) {}

export class PullRequestCommentDto extends createZodDto(pullRequestCommentSchema) {}

/**
 * One entry of a pull request's conversation, oldest first. `kind` says which
 * fields carry it: a `comment` and a `review` have a `body`, a `review` its
 * `state`, a `commit` its `sha` and its message as `body`, an `event` its
 * `event` and, for a review request, the `subject` it was asked of.
 */
export class PullRequestActivityItemDto extends createZodDto(pullRequestActivityItemSchema) {}

export class WatchedRepositoryDto extends createZodDto(watchedRepositorySchema) {}

/** Where the page is in the repositories the filter keeps. */
export class WatchedRepositoryPageMetaDto extends createZodDto(watchedRepositoryPageMetaSchema) {}

/** `GET /pulls/repositories`: one page of the repositories, by full name. */
export class WatchedRepositoryPageDto extends createZodDto(watchedRepositoryPageSchema) {}
