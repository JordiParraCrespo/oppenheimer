import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  CI_FINDING_FLAKE,
  CI_FINDING_RELATIONS,
  type CiFindingFlake,
  type CiFindingRelation,
  PULL_REQUEST_ANALYTICS_RANGES,
  PULL_REQUEST_LANES,
  type PullRequestAnalyticsRange,
  type PullRequestLane,
} from '@oppenheimer/shared';
import { UnreadableRepositoryDto } from './pull-request.response.dto';

/** A figure this period and the one before it. */
export class AnalyticsFigureDto {
  @ApiProperty()
  value!: number;

  @ApiProperty()
  previous!: number;
}

/** A median in hours, this period and the one before; null when nothing was measured. */
export class AnalyticsMedianDto {
  @ApiPropertyOptional({ nullable: true, type: Number })
  value!: number | null;

  @ApiPropertyOptional({ nullable: true, type: Number })
  previous!: number | null;
}

export class AnalyticsDayDto {
  @ApiProperty({ format: 'date', example: '2026-10-04' })
  date!: string;

  @ApiProperty()
  created!: number;

  @ApiProperty()
  merged!: number;
}

export class AnalyticsLaneDto {
  @ApiProperty({ enum: PULL_REQUEST_LANES })
  lane!: PullRequestLane;

  @ApiProperty()
  value!: number;

  @ApiProperty()
  previous!: number;
}

export class AnalyticsWaitingDto {
  @ApiProperty({
    enum: [
      'draft',
      'conflicts',
      'checks_failing',
      'checks_running',
      'checks_unavailable',
      'changes_requested',
      'behind',
      'approval_required',
    ],
  })
  reason!: string;

  @ApiProperty({ description: 'Open pull requests held by it now.' })
  value!: number;

  @ApiPropertyOptional({
    nullable: true,
    type: Number,
    description: 'Median hours they have been open.',
  })
  medianHours!: number | null;
}

/** The project a read was narrowed to: what it holds, and how much of that is watched. */
export class PullRequestAnalyticsProjectDto {
  @ApiProperty({ description: 'The repositories the project holds.' })
  repositories!: number;

  @ApiProperty({
    description:
      'Of those, the ones the caller watches: the only ones counted. Zero answers an empty period.',
  })
  watched!: number;
}

/** One check's diagnosed failures in the period. */
export class AnalyticsCiCheckDto {
  @ApiProperty({ example: 'unit' })
  check!: string;

  @ApiProperty()
  diagnosed!: number;

  @ApiProperty({ description: 'Of those, the ones diagnosed as a flake.' })
  flaky!: number;
}

export class AnalyticsCiRelationDto {
  @ApiProperty({ enum: CI_FINDING_RELATIONS })
  relation!: CiFindingRelation;

  @ApiProperty()
  value!: number;
}

/** One diagnosis, as the newest-first list shows it. */
export class AnalyticsCiFindingDto {
  @ApiProperty({
    type: String,
    nullable: true,
    description: 'The installation that reaches the repository; null for one only a token opens.',
  })
  installationId!: string | null;

  @ApiProperty()
  githubRepoId!: number;

  @ApiProperty({ example: 'acme-labs/xrp-mobile' })
  repository!: string;

  @ApiProperty()
  number!: number;

  @ApiProperty({ example: 'unit' })
  check!: string;

  @ApiProperty({ description: 'Why it failed, in a sentence or two.' })
  rootCause!: string;

  @ApiProperty({ enum: CI_FINDING_FLAKE })
  flake!: CiFindingFlake;

  @ApiProperty({ enum: CI_FINDING_RELATIONS })
  relation!: CiFindingRelation;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;
}

/**
 * The failures someone diagnosed (`pull_request_ci_finding`): one row per
 * check and head commit that a person or a bot looked at, not every red run.
 */
export class AnalyticsCiDto {
  @ApiProperty({ description: 'Diagnoses first made in the period.' })
  diagnosed!: number;

  @ApiProperty({ description: 'Of those, the ones diagnosed as a flake.' })
  flaky!: number;

  @ApiPropertyOptional({
    nullable: true,
    type: Number,
    description: 'Flaky over diagnosed, 0 to 1; null when nothing was diagnosed.',
  })
  flakyShare!: number | null;

  @ApiProperty({
    type: [AnalyticsCiCheckDto],
    description: 'The most diagnosed checks first, at most eight.',
  })
  checks!: AnalyticsCiCheckDto[];

  @ApiProperty({ description: 'How many checks were diagnosed in all.' })
  checkCount!: number;

  @ApiProperty({
    type: [AnalyticsCiRelationDto],
    description: 'Whether the change caused them: every relation, zero included.',
  })
  relations!: AnalyticsCiRelationDto[];

  @ApiProperty({ type: [AnalyticsCiFindingDto], description: 'The newest ten, with their causes.' })
  latest!: AnalyticsCiFindingDto[];
}

/**
 * The pull requests sessions followed in the period (`pull.watched` in their
 * logs) and what came of them, matched against the closed pull requests this
 * read took.
 */
export class AnalyticsAgentFunnelDto {
  @ApiProperty({ description: 'Pull requests a session asked to follow in the period.' })
  followed!: number;

  @ApiProperty()
  merged!: number;

  @ApiProperty({ description: 'Closed without merging.' })
  closed!: number;

  @ApiProperty({
    description:
      'Not among the closed pull requests read: open, or past what a capped read took (`complete`).',
  })
  notClosed!: number;

  @ApiPropertyOptional({
    nullable: true,
    type: Number,
    description: 'Merged over followed, 0 to 1; null when no session followed one.',
  })
  mergedShare!: number | null;
}

/** One review session started in the period. */
export class AnalyticsReviewSessionDto {
  @ApiProperty({ format: 'uuid' })
  sessionId!: string;

  @ApiProperty({ format: 'uuid' })
  installationId!: string;

  @ApiProperty()
  githubRepoId!: number;

  @ApiProperty()
  number!: number;

  @ApiProperty({ example: 'acme-labs/xrp-mobile', description: 'As it was when it started.' })
  repository!: string;

  @ApiProperty({ description: 'The pull request’s title when it started.' })
  title!: string;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiPropertyOptional({
    nullable: true,
    type: Number,
    description: 'Hours to its first stop or close; null while it has neither.',
  })
  hours!: number | null;
}

/**
 * The pull requests reviewed in a session (`pull_request_review_session`),
 * and how long each took: from its start to the first stop or close its log
 * holds, which a restart does not move.
 */
export class AnalyticsReviewSessionsDto {
  @ApiProperty({ description: 'Review sessions started in the period.' })
  started!: number;

  @ApiProperty({ description: 'Of those, the ones that stopped or closed: the ones measured.' })
  finished!: number;

  @ApiProperty({ description: 'Still open: counted, never measured.' })
  open!: number;

  @ApiPropertyOptional({ nullable: true, type: Number, description: 'In hours.' })
  medianHours!: number | null;

  @ApiPropertyOptional({ nullable: true, type: Number, description: 'In hours.' })
  p75Hours!: number | null;

  @ApiProperty({
    description: 'False when more started than one read takes; the figures count the newest.',
  })
  complete!: boolean;

  @ApiProperty({ type: [AnalyticsReviewSessionDto], description: 'The newest ten.' })
  latest!: AnalyticsReviewSessionDto[];
}

/** `GET /pulls/analytics`: the watched repositories' review period against the one before. */
export class PullRequestAnalyticsResponseDto {
  @ApiProperty({ enum: PULL_REQUEST_ANALYTICS_RANGES })
  range!: PullRequestAnalyticsRange;

  @ApiProperty({ format: 'date-time' })
  from!: string;

  @ApiProperty({ format: 'date-time' })
  to!: string;

  @ApiProperty({ type: AnalyticsFigureDto })
  created!: AnalyticsFigureDto;

  @ApiProperty({ type: AnalyticsFigureDto })
  merged!: AnalyticsFigureDto;

  @ApiProperty({ type: AnalyticsFigureDto, description: 'Pull requests the caller reviewed.' })
  reviewedByYou!: AnalyticsFigureDto;

  @ApiProperty({
    type: AnalyticsMedianDto,
    description: 'Opened to first review by someone else, in hours.',
  })
  waitForReview!: AnalyticsMedianDto;

  @ApiProperty({
    type: AnalyticsMedianDto,
    description: 'Same, for pull requests sessions opened.',
  })
  waitForReviewAgents!: AnalyticsMedianDto;

  @ApiProperty({ type: AnalyticsMedianDto, description: 'Same, for pull requests people opened.' })
  waitForReviewPeople!: AnalyticsMedianDto;

  @ApiProperty({ type: AnalyticsMedianDto, description: 'Opened to merged, in hours.' })
  timeToMerge!: AnalyticsMedianDto;

  @ApiProperty({ type: [AnalyticsDayDto] })
  days!: AnalyticsDayDto[];

  @ApiProperty({
    enum: ['day', 'week'],
    description:
      'What one entry of `days` covers: a day, or — over a quarter — the week it starts, as the artboard draws it.',
  })
  bucket!: 'day' | 'week';

  @ApiProperty({ type: [AnalyticsLaneDto], description: 'Merged pull requests by lane.' })
  lanes!: AnalyticsLaneDto[];

  @ApiProperty({
    type: [AnalyticsWaitingDto],
    description: 'What holds the open pull requests now.',
  })
  waiting!: AnalyticsWaitingDto[];

  @ApiProperty({
    description:
      'False when more pull requests closed in the window than one read takes in full; the figures then count the most recently closed.',
  })
  complete!: boolean;

  @ApiProperty({ type: [UnreadableRepositoryDto] })
  unreadable!: UnreadableRepositoryDto[];

  @ApiPropertyOptional({
    type: PullRequestAnalyticsProjectDto,
    nullable: true,
    description: 'Set when `projectId` narrowed the read; null for every watched repository.',
  })
  project!: PullRequestAnalyticsProjectDto | null;

  @ApiProperty({ type: AnalyticsCiDto })
  ci!: AnalyticsCiDto;

  @ApiProperty({ type: AnalyticsAgentFunnelDto })
  agentFunnel!: AnalyticsAgentFunnelDto;

  @ApiProperty({ type: AnalyticsReviewSessionsDto })
  reviewSessions!: AnalyticsReviewSessionsDto;
}
