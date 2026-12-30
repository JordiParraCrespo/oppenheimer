import {
  analyticsAgentFunnelSchema,
  analyticsCiCheckSchema,
  analyticsCiFindingSchema,
  analyticsCiRelationSchema,
  analyticsCiSchema,
  analyticsDaySchema,
  analyticsFigureSchema,
  analyticsLaneSchema,
  analyticsMedianSchema,
  analyticsReviewSessionSchema,
  analyticsReviewSessionsSchema,
  analyticsWaitingSchema,
  pullRequestAnalyticsProjectSchema,
  pullRequestAnalyticsResponseSchema,
} from '@oppenheimer/api-contracts/pull-requests';
import { createZodDto } from 'nestjs-zod';

/** A figure this period and the one before it. */
export class AnalyticsFigureDto extends createZodDto(analyticsFigureSchema) {}

/** A median in hours, this period and the one before; null when nothing was measured. */
export class AnalyticsMedianDto extends createZodDto(analyticsMedianSchema) {}

export class AnalyticsDayDto extends createZodDto(analyticsDaySchema) {}

export class AnalyticsLaneDto extends createZodDto(analyticsLaneSchema) {}

export class AnalyticsWaitingDto extends createZodDto(analyticsWaitingSchema) {}

/** The project a read was narrowed to: what it holds, and how much of that is watched. */
export class PullRequestAnalyticsProjectDto extends createZodDto(
  pullRequestAnalyticsProjectSchema,
) {}

/** One check's diagnosed failures in the period. */
export class AnalyticsCiCheckDto extends createZodDto(analyticsCiCheckSchema) {}

export class AnalyticsCiRelationDto extends createZodDto(analyticsCiRelationSchema) {}

/** One diagnosis, as the newest-first list shows it. */
export class AnalyticsCiFindingDto extends createZodDto(analyticsCiFindingSchema) {}

/**
 * The failures someone diagnosed (`pull_request_ci_finding`): one row per
 * check and head commit that a person or a bot looked at, not every red run.
 */
export class AnalyticsCiDto extends createZodDto(analyticsCiSchema) {}

/**
 * The pull requests sessions followed in the period (`pull.watched` in their
 * logs) and what came of them, matched against the closed pull requests this
 * read took.
 */
export class AnalyticsAgentFunnelDto extends createZodDto(analyticsAgentFunnelSchema) {}

/** One review session started in the period. */
export class AnalyticsReviewSessionDto extends createZodDto(analyticsReviewSessionSchema) {}

/**
 * The pull requests reviewed in a session (`pull_request_review_session`),
 * and how long each took: from its start to the first stop or close its log
 * holds, which a restart does not move.
 */
export class AnalyticsReviewSessionsDto extends createZodDto(analyticsReviewSessionsSchema) {}

/** `GET /pulls/analytics`: the watched repositories' review period against the one before. */
export class PullRequestAnalyticsResponseDto extends createZodDto(
  pullRequestAnalyticsResponseSchema,
) {}
