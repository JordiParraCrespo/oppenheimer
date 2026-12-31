import {
  CI_FINDING_FLAKE,
  CI_FINDING_RELATIONS,
  PULL_REQUEST_ANALYTICS_RANGES,
  PULL_REQUEST_LANES,
  PULL_REQUEST_MERGE_BLOCKERS,
} from '@oppenheimer/shared';
import { calendarDateSchema, instantSchema, uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';
import { unreadableRepositorySchema } from './pull-request.response.schema.js';

/** A figure this period and the one before it. */
export const analyticsFigureSchema = z
  .object({
    value: z.number(),
    previous: z.number(),
  })
  .meta({ id: 'AnalyticsFigureDto' });

/** A median in hours, this period and the one before; null when nothing was measured. */
export const analyticsMedianSchema = z
  .object({
    value: z
      .number()
      .nullable()
      .optional()
      .meta({ description: 'Null when nothing was measured in the period.' }),
    previous: z.number().nullable().optional().meta({
      description: 'The same for the period before; null when nothing was measured in it.',
    }),
  })
  .meta({ id: 'AnalyticsMedianDto' });

export const analyticsDaySchema = z
  .object({
    date: calendarDateSchema.meta({ example: '2026-10-04' }),
    created: z.number(),
    merged: z.number(),
  })
  .meta({ id: 'AnalyticsDayDto' });

export const analyticsLaneSchema = z
  .object({
    lane: z.enum(PULL_REQUEST_LANES),
    value: z.number(),
    previous: z.number(),
  })
  .meta({ id: 'AnalyticsLaneDto' });

export const analyticsWaitingSchema = z
  .object({
    reason: z.enum(PULL_REQUEST_MERGE_BLOCKERS),
    value: z.number().meta({ description: 'Open pull requests held by it now.' }),
    medianHours: z.number().nullable().optional().meta({
      description:
        'Median hours they have been open. Null if nothing is held by it, and such a reason is not listed.',
    }),
  })
  .meta({ id: 'AnalyticsWaitingDto' });

/** The project a read was narrowed to: what it holds, and how much of that is watched. */
export const pullRequestAnalyticsProjectSchema = z
  .object({
    repositories: z.number().meta({ description: 'The repositories the project holds.' }),
    watched: z.number().meta({
      description:
        'Of those, the ones the caller watches: the only ones counted. Zero answers an empty period.',
    }),
  })
  .meta({ id: 'PullRequestAnalyticsProjectDto' });

/** One check's diagnosed failures in the period. */
export const analyticsCiCheckSchema = z
  .object({
    check: z.string().meta({ example: 'unit' }),
    diagnosed: z.number(),
    flaky: z.number().meta({ description: 'Of those, the ones diagnosed as a flake.' }),
  })
  .meta({ id: 'AnalyticsCiCheckDto' });

export const analyticsCiRelationSchema = z
  .object({
    relation: z.enum(CI_FINDING_RELATIONS),
    value: z.number(),
  })
  .meta({ id: 'AnalyticsCiRelationDto' });

/** One diagnosis, as the newest-first list shows it. */
export const analyticsCiFindingSchema = z
  .object({
    installationId: z.string().nullable().meta({
      description: 'The installation that reaches the repository; null for one only a token opens.',
    }),
    githubRepoId: z.number(),
    repository: z.string().meta({ example: 'acme-labs/xrp-mobile' }),
    number: z.number(),
    check: z.string().meta({ example: 'unit' }),
    rootCause: z.string().meta({ description: 'Why it failed, in a sentence or two.' }),
    flake: z.enum(CI_FINDING_FLAKE),
    relation: z.enum(CI_FINDING_RELATIONS),
    createdAt: instantSchema,
  })
  .meta({ id: 'AnalyticsCiFindingDto' });

/**
 * The failures someone diagnosed (`pull_request_ci_finding`): one row per
 * check and head commit that a person or a bot looked at, not every red run.
 */
export const analyticsCiSchema = z
  .object({
    diagnosed: z.number().meta({ description: 'Diagnoses first made in the period.' }),
    flaky: z.number().meta({ description: 'Of those, the ones diagnosed as a flake.' }),
    flakyShare: z
      .number()
      .nullable()
      .optional()
      .meta({ description: 'Flaky over diagnosed, 0 to 1; null when nothing was diagnosed.' }),
    checks: z
      .array(analyticsCiCheckSchema)
      .meta({ description: 'The most diagnosed checks first, at most eight.' }),
    checkCount: z.number().meta({ description: 'How many checks were diagnosed in all.' }),
    relations: z
      .array(analyticsCiRelationSchema)
      .meta({ description: 'Whether the change caused them: every relation, zero included.' }),
    latest: z
      .array(analyticsCiFindingSchema)
      .meta({ description: 'The newest ten, with their causes.' }),
  })
  .meta({ id: 'AnalyticsCiDto' });

/**
 * The pull requests sessions followed in the period (`pull.watched` in their
 * logs) and what came of them, matched against the closed pull requests this
 * read took.
 */
export const analyticsAgentFunnelSchema = z
  .object({
    followed: z
      .number()
      .meta({ description: 'Pull requests a session asked to follow in the period.' }),
    merged: z.number(),
    closed: z.number().meta({ description: 'Closed without merging.' }),
    notClosed: z.number().meta({
      description:
        'Not among the closed pull requests read: open, or past what a capped read took (`complete`).',
    }),
    mergedShare: z
      .number()
      .nullable()
      .optional()
      .meta({ description: 'Merged over followed, 0 to 1; null when no session followed one.' }),
  })
  .meta({ id: 'AnalyticsAgentFunnelDto' });

/** One review session started in the period. */
export const analyticsReviewSessionSchema = z
  .object({
    sessionId: uuidSchema,
    installationId: uuidSchema,
    githubRepoId: z.number(),
    number: z.number(),
    repository: z
      .string()
      .meta({ description: 'As it was when it started.', example: 'acme-labs/xrp-mobile' }),
    title: z.string().meta({ description: 'The pull request’s title when it started.' }),
    createdAt: instantSchema,
    hours: z
      .number()
      .nullable()
      .optional()
      .meta({ description: 'Hours to its first stop or close; null while it has neither.' }),
  })
  .meta({ id: 'AnalyticsReviewSessionDto' });

/**
 * The pull requests reviewed in a session (`pull_request_review_session`),
 * and how long each took: from its start to the first stop or close its log
 * holds, which a restart does not move.
 */
export const analyticsReviewSessionsSchema = z
  .object({
    started: z.number().meta({ description: 'Review sessions started in the period.' }),
    finished: z
      .number()
      .meta({ description: 'Of those, the ones that stopped or closed: the ones measured.' }),
    open: z.number().meta({ description: 'Still open: counted, never measured.' }),
    medianHours: z
      .number()
      .nullable()
      .optional()
      .meta({ description: 'In hours. Null when none finished.' }),
    p75Hours: z
      .number()
      .nullable()
      .optional()
      .meta({ description: 'In hours. Null when none finished.' }),
    latest: z
      .array(analyticsReviewSessionSchema)
      .meta({ description: 'The newest ten; `started` says how many there are in all.' }),
  })
  .meta({ id: 'AnalyticsReviewSessionsDto' });

/** `GET /pulls/analytics`: the watched repositories' review period against the one before. */
export const pullRequestAnalyticsResponseSchema = z
  .object({
    range: z.enum(PULL_REQUEST_ANALYTICS_RANGES),
    from: instantSchema,
    to: instantSchema,
    created: analyticsFigureSchema,
    merged: analyticsFigureSchema,
    reviewedByYou: analyticsFigureSchema.meta({
      description: 'Pull requests the caller reviewed.',
    }),
    waitForReview: analyticsMedianSchema.meta({
      description: 'Opened to first review by someone else, in hours.',
    }),
    waitForReviewAgents: analyticsMedianSchema.meta({
      description: 'Same, for pull requests sessions opened.',
    }),
    waitForReviewPeople: analyticsMedianSchema.meta({
      description: 'Same, for pull requests people opened.',
    }),
    timeToMerge: analyticsMedianSchema.meta({ description: 'Opened to merged, in hours.' }),
    days: z.array(analyticsDaySchema),
    bucket: z.enum(['day', 'week']).meta({
      description:
        'What one entry of `days` covers: a day, or — over a quarter — the week it starts, as the artboard draws it.',
    }),
    lanes: z.array(analyticsLaneSchema).meta({ description: 'Merged pull requests by lane.' }),
    waiting: z
      .array(analyticsWaitingSchema)
      .meta({ description: 'What holds the open pull requests now.' }),
    complete: z.boolean().meta({
      description:
        'False when more pull requests closed in the window than one read takes in full, or a repository has more open than are listed; the figures then count the most recent ones.',
    }),
    unreadable: z.array(unreadableRepositorySchema),
    project: pullRequestAnalyticsProjectSchema.nullable().optional().meta({
      description: 'Set when `projectId` narrowed the read; null for every watched repository.',
    }),
    ci: analyticsCiSchema,
    agentFunnel: analyticsAgentFunnelSchema,
    reviewSessions: analyticsReviewSessionsSchema,
  })
  .meta({ id: 'PullRequestAnalyticsResponseDto' });
