import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PaginatedResponseDto } from '@oppenheimer/backend-core';
import {
  PULL_REQUEST_LANES,
  PULL_REQUEST_SCOPES,
  type PullRequestLane,
  type PullRequestScope,
} from '@oppenheimer/shared';
import { CiFindingResponseDto } from './ci-finding.response.dto';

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
const BLOCKERS = [
  'draft',
  'conflicts',
  'checks_failing',
  'checks_running',
  'checks_unavailable',
  'changes_requested',
  'behind',
  'approval_required',
] as const;
const CHECK_STATES = ['passing', 'failing', 'running', 'none', 'unavailable'] as const;
const REFUSALS = ['forbidden', 'not_found', 'rate_limited', 'failed'] as const;
const GATE_STATES = ['done', 'failed', 'pending'] as const;

/** Why the lane policy put a pull request where it is; the console words it. */
export class PullRequestLaneReasonDto {
  @ApiProperty({ enum: LANE_REASONS })
  code!: (typeof LANE_REASONS)[number];

  @ApiPropertyOptional({ description: 'The risky directory, for `risky_path`.', example: 'auth/' })
  path?: string;

  @ApiPropertyOptional({ description: 'Changed lines, additions and deletions together.' })
  lines?: number;

  @ApiPropertyOptional()
  files?: number;
}

/** One row of the queue. */
export class PullRequestRowDto {
  @ApiProperty({
    format: 'uuid',
    nullable: true,
    type: String,
    description:
      'The installation that reaches the repository; null for one read through your own GitHub tokens.',
  })
  installationId!: string | null;

  @ApiProperty()
  githubRepoId!: number;

  @ApiProperty({ example: 'acme-labs/xrp-mobile' })
  repository!: string;

  @ApiProperty()
  number!: number;

  @ApiProperty()
  title!: string;

  @ApiProperty({ description: 'A GitHub login.' })
  author!: string;

  @ApiProperty({
    enum: ['session', 'person'],
    description: 'A session’s when its branch is one a session pushed.',
  })
  authorKind!: 'session' | 'person';

  @ApiProperty({ example: 'oppenheimer/keychain-tokens' })
  headRef!: string;

  @ApiProperty({
    description:
      'The head commit this read saw. A merge that names it is refused once newer commits land; a new push is a new wait in the Inbox.',
  })
  headSha!: string;

  @ApiProperty({ enum: PULL_REQUEST_SCOPES })
  scope!: PullRequestScope;

  @ApiProperty({ enum: PULL_REQUEST_LANES })
  lane!: PullRequestLane;

  @ApiProperty({ type: PullRequestLaneReasonDto })
  laneReason!: PullRequestLaneReasonDto;

  @ApiProperty()
  additions!: number;

  @ApiProperty()
  deletions!: number;

  @ApiProperty({
    enum: CHECK_STATES,
    description: '`unavailable`: GitHub would not show them, and `checksRefusal` says why.',
  })
  checks!: (typeof CHECK_STATES)[number];

  @ApiProperty({
    enum: REFUSALS,
    nullable: true,
    description: 'Why `checks` is `unavailable`; null when GitHub showed them.',
  })
  checksRefusal!: (typeof REFUSALS)[number] | null;

  @ApiProperty({
    enum: ['files', 'reviews'],
    isArray: true,
    description:
      'What GitHub did not give on this read: unread files make the lane size-only, unread reviews leave the review gate pending.',
  })
  unread!: ('files' | 'reviews')[];

  @ApiProperty({
    description: 'False on a conflict with the base; true while GitHub is still computing it.',
  })
  mergeable!: boolean;

  @ApiPropertyOptional({
    enum: BLOCKERS,
    nullable: true,
    description: 'What holds it, or null when it can merge.',
  })
  blocker!: (typeof BLOCKERS)[number] | null;

  @ApiProperty({ description: 'Seconds since it was opened.' })
  waitingSeconds!: number;

  @ApiProperty()
  draft!: boolean;

  @ApiProperty({ example: 'https://github.com/acme-labs/xrp-mobile/pull/12' })
  htmlUrl!: string;
}

export class PullRequestScopeCountsDto {
  @ApiProperty({ description: 'Every open pull request, whatever its scope.' })
  all!: number;

  @ApiProperty()
  mine!: number;

  @ApiProperty()
  requested!: number;

  @ApiProperty()
  watching!: number;
}

export class PullRequestLaneCountsDto {
  @ApiProperty()
  deep!: number;

  @ApiProperty()
  medium!: number;

  @ApiProperty()
  quick!: number;
}

const READ_GAPS = ['repository', 'pull_requests', 'files', 'checks', 'reviews'] as const;

/**
 * Something GitHub did not give on this read: what, and the refusal it gave.
 *
 * It names no repository. Nothing shows one — the notice is one line about
 * what GitHub did, not a list — and the period's numbers are kept in the
 * browser's storage, where a private repository's name does not belong
 * (`frontend-consumer`'s `persistence.ts`).
 */
export class UnreadableRepositoryDto {
  @ApiProperty({
    enum: READ_GAPS,
    description:
      '`repository`: its pull requests could not be listed; `pull_requests`: some could not be read; the rest: that part of some of them.',
  })
  what!: (typeof READ_GAPS)[number];

  @ApiProperty({
    enum: REFUSALS,
    description: 'The refusal GitHub gave: no access, gone, wait, or no answer.',
  })
  refusal!: (typeof REFUSALS)[number];
}

/** Where the page is in the pull requests the filter keeps. */
export class PullRequestQueuePageMetaDto {
  @ApiProperty({ description: 'Pull requests the scope, lane and search keep, across every page.' })
  total!: number;

  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 25 })
  limit!: number;

  @ApiProperty({ example: 2 })
  totalPages!: number;
}

/**
 * `GET /pulls`: one page of one scope's queue, with what the header and the
 * scope and lane controls count, and how fresh the stored copy is.
 */
export class PullRequestQueueResponseDto extends PaginatedResponseDto(
  PullRequestRowDto,
  PullRequestQueuePageMetaDto,
) {
  @ApiProperty({
    type: PullRequestScopeCountsDto,
    description: 'Every scope under the search, whatever the page asks for.',
  })
  scopes!: PullRequestScopeCountsDto;

  @ApiProperty({
    type: PullRequestLaneCountsDto,
    description: 'Within the scope asked for, under the search, whatever lane the page narrows to.',
  })
  lanes!: PullRequestLaneCountsDto;

  @ApiProperty({ description: 'In the scope asked for, nothing holds them.' })
  readyToMerge!: number;

  @ApiProperty()
  withConflicts!: number;

  @ApiPropertyOptional({ nullable: true, type: Number })
  oldestWaitingSeconds!: number | null;

  @ApiPropertyOptional({
    nullable: true,
    type: String,
    description:
      'The caller’s GitHub login; null until they connect GitHub, and nothing is done in their name.',
  })
  viewerLogin!: string | null;

  @ApiProperty({
    type: [UnreadableRepositoryDto],
    description: 'What GitHub did not give on the reads behind the stored pull requests.',
  })
  unreadable!: UnreadableRepositoryDto[];

  @ApiProperty({
    description:
      'A watched repository has not been read from GitHub whole yet, so its pull requests may be missing: not an empty queue. Ask again while this is true.',
  })
  syncing!: boolean;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description:
      'When the least recently read of the watched repositories was last read from GitHub whole; null while one is syncing or none is watched.',
  })
  syncedAt!: string | null;
}

export class PullRequestGateDto {
  @ApiProperty({ enum: ['checks', 'conflicts', 'merge'] })
  id!: 'checks' | 'conflicts' | 'merge';

  @ApiProperty({ enum: GATE_STATES })
  state!: (typeof GATE_STATES)[number];
}

/** One check that failed on the head, as GitHub named it and summed it up. */
export class PullRequestFailingCheckDto {
  @ApiProperty({ description: 'The check run’s name, or the commit status’s context.' })
  name!: string;

  @ApiProperty({ type: String, nullable: true, description: 'Where its log or details are.' })
  url!: string | null;

  @ApiProperty({ type: String, nullable: true, description: 'Its one-line result.' })
  title!: string | null;

  @ApiProperty({ type: String, nullable: true, description: 'The start of its summary.' })
  summary!: string | null;
}

export class PullRequestChecksDto {
  @ApiProperty({ enum: CHECK_STATES })
  state!: (typeof CHECK_STATES)[number];

  @ApiProperty()
  total!: number;

  @ApiProperty()
  passed!: number;

  @ApiProperty()
  failed!: number;

  @ApiProperty()
  pending!: number;

  @ApiProperty({
    type: [PullRequestFailingCheckDto],
    description: 'The checks that failed on the head; empty when none did or they were not read.',
  })
  failing!: PullRequestFailingCheckDto[];
}

export class PullRequestReviewerDto {
  @ApiProperty()
  login!: string;

  @ApiProperty({ enum: ['approved', 'changes_requested', 'commented', 'requested'] })
  state!: 'approved' | 'changes_requested' | 'commented' | 'requested';
}

/** `GET /pulls/…`: the briefing. */
export class PullRequestDetailResponseDto extends PullRequestRowDto {
  @ApiProperty({ description: 'The description, as written (Markdown).' })
  body!: string;

  @ApiProperty()
  baseRef!: string;

  @ApiProperty({
    description:
      'Whether the head branch is in another repository (a fork), which a session cannot check out yet.',
  })
  fromFork!: boolean;

  @ApiProperty({ enum: ['open', 'merged', 'closed'] })
  state!: 'open' | 'merged' | 'closed';

  @ApiProperty()
  changedFiles!: number;

  @ApiProperty({
    type: [String],
    description: 'The top-level directories it touches, most files first.',
  })
  folders!: string[];

  @ApiProperty({ type: PullRequestChecksDto })
  checkCounts!: PullRequestChecksDto;

  @ApiProperty({
    type: [CiFindingResponseDto],
    description:
      'What the failing checks on the head came to, one per check that was looked into; empty when none was.',
  })
  ciFindings!: CiFindingResponseDto[];

  @ApiProperty({ type: [PullRequestGateDto] })
  gates!: PullRequestGateDto[];

  @ApiProperty({ type: [PullRequestReviewerDto] })
  reviewers!: PullRequestReviewerDto[];

  @ApiPropertyOptional({ nullable: true, type: String })
  viewerLogin!: string | null;
}

export class PullRequestFileDto {
  @ApiProperty()
  path!: string;

  @ApiPropertyOptional({ nullable: true, type: String })
  previousPath!: string | null;

  @ApiProperty({ example: 'modified' })
  status!: string;

  @ApiProperty()
  additions!: number;

  @ApiProperty()
  deletions!: number;

  @ApiPropertyOptional({
    nullable: true,
    type: String,
    description: 'The unified diff; null for a binary file or one GitHub will not show.',
  })
  patch!: string | null;
}

export class PullRequestCommentDto {
  @ApiProperty()
  id!: number;

  @ApiProperty()
  path!: string;

  @ApiPropertyOptional({ nullable: true, type: Number })
  line!: number | null;

  @ApiProperty({ enum: ['LEFT', 'RIGHT'] })
  side!: 'LEFT' | 'RIGHT';

  @ApiProperty()
  body!: string;

  @ApiProperty()
  author!: string;

  @ApiPropertyOptional({
    nullable: true,
    type: Boolean,
    description:
      'Whether the author is the repository’s owner, a member or a collaborator (false: anyone else); null when GitHub did not say.',
  })
  authorIsInsider!: boolean | null;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;
}

/**
 * One entry of a pull request's conversation, oldest first. `kind` says which
 * fields carry it: a `comment` and a `review` have a `body`, a `review` its
 * `state`, a `commit` its `sha` and its message as `body`, an `event` its
 * `event` and, for a review request, the `subject` it was asked of.
 */
export class PullRequestActivityItemDto {
  @ApiProperty({ example: 'comment:1874' })
  id!: string;

  @ApiProperty({ enum: ['comment', 'commit', 'review', 'event'] })
  kind!: 'comment' | 'commit' | 'review' | 'event';

  @ApiProperty({ description: 'A GitHub login; a commit’s author name.' })
  author!: string;

  @ApiPropertyOptional({
    nullable: true,
    type: Boolean,
    description:
      'For a comment or a review: whether its author is the repository’s owner, a member or a collaborator (false: anyone else); null when GitHub did not say or for a commit or event.',
  })
  authorIsInsider!: boolean | null;

  @ApiProperty({ format: 'date-time' })
  at!: string;

  @ApiPropertyOptional({
    nullable: true,
    type: String,
    description: 'Markdown, or a commit message.',
  })
  body!: string | null;

  @ApiPropertyOptional({
    nullable: true,
    enum: ['approved', 'changes_requested', 'commented', 'dismissed'],
  })
  state!: 'approved' | 'changes_requested' | 'commented' | 'dismissed' | null;

  @ApiPropertyOptional({ nullable: true, type: String })
  sha!: string | null;

  @ApiPropertyOptional({
    nullable: true,
    enum: ACTIVITY_EVENTS,
  })
  event!: (typeof ACTIVITY_EVENTS)[number] | null;

  @ApiPropertyOptional({ nullable: true, type: String })
  subject!: string | null;
}

export class WatchedRepositoryDto {
  @ApiProperty({
    format: 'uuid',
    nullable: true,
    type: String,
    description:
      'The installation that reaches the repository; null for one read through your own GitHub tokens.',
  })
  installationId!: string | null;

  @ApiProperty()
  githubRepoId!: number;

  @ApiProperty({ example: 'acme-labs/xrp-mobile' })
  fullName!: string;

  @ApiProperty()
  private!: boolean;

  @ApiProperty({ description: 'Not watched until the caller switches it on.' })
  watching!: boolean;
}

/** Where the page is in the repositories the filter keeps. */
export class WatchedRepositoryPageMetaDto {
  @ApiProperty({ description: 'Repositories the filter keeps, across every page.' })
  total!: number;

  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 25 })
  limit!: number;

  @ApiProperty({ example: 2 })
  totalPages!: number;
}

/** `GET /pulls/repositories`: one page of the repositories, by full name. */
export class WatchedRepositoryPageDto extends PaginatedResponseDto(
  WatchedRepositoryDto,
  WatchedRepositoryPageMetaDto,
) {}
