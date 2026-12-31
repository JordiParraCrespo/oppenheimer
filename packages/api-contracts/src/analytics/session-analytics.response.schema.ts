import { SESSION_PLACES } from '@oppenheimer/shared';
import { uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';
import { analyticsRangeResponseSchema } from './analytics-range.response.schema.js';

/** The range's headline figures. */
export const sessionAnalyticsTotalsSchema = z
  .object({
    sessions: z.number().meta({
      description:
        'Sessions that lived in the range: requested in it, active in it, or still running through it.',
    }),
    started: z.number().meta({ description: 'Sessions requested in the range.' }),
    failedStarts: z.number().meta({ description: 'Starts that failed before the agent ran.' }),
    restarts: z.number().meta({
      description: 'Times an agent was started again in the same session (`session.restarted`).',
    }),
    measuredSessions: z.number().meta({
      description:
        'Sessions whose agent reported a state in the range; the time figures cover these.',
    }),
    workingSeconds: z.number().nullable().optional().meta({
      description: 'Seconds the agents were working; null when no agent reported a state.',
    }),
    blockedSeconds: z.number().nullable().optional().meta({
      description:
        'Seconds the agents were blocked on you: a question or a permission. Null when no agent reported a state.',
    }),
    idleSeconds: z.number().nullable().optional().meta({
      description:
        'Seconds the agents sat at their prompt, idle or done. Null when no agent reported a state.',
    }),
    answers: z.number().meta({
      description: 'Waits that began in the range and ended with the agent working again.',
    }),
    answerMedianSeconds: z.number().nullable().optional().meta({
      description:
        'Median seconds from an agent becoming blocked to it working again. Null when no wait was answered.',
    }),
    answerP75Seconds: z
      .number()
      .nullable()
      .optional()
      .meta({ description: 'The 75th percentile of the same. Null when no wait was answered.' }),
    sessionsPerTask: z.number().nullable().optional().meta({
      description:
        'Sessions per task, over the tasks holding any of these sessions; null when none does.',
    }),
    tasks: z.number().meta({ description: 'Tasks holding any of these sessions.' }),
    pullsFollowed: z.number().meta({
      description:
        'Distinct pull requests the agents began following in the range (`pull.watched`).',
    }),
  })
  .meta({ id: 'SessionAnalyticsTotalsDto' });

export const sessionWaitingDaySchema = z
  .object({
    medianSeconds: z.number().nullable().optional().meta({
      description: 'Median seconds the day’s waits took to be answered; null on a day with none.',
    }),
    p75Seconds: z
      .number()
      .nullable()
      .optional()
      .meta({ description: 'The 75th percentile of the same; null on a day with none.' }),
    answers: z.number().meta({ description: 'Answered waits that began that day.' }),
  })
  .meta({ id: 'SessionWaitingDayDto' });

export const sessionSlowestHourSchema = z
  .object({
    hour: z
      .number()
      .min(0)
      .max(23)
      .meta({ description: 'The clock hour the waits began in, in `timeZone`.' }),
    medianSeconds: z.number(),
    answers: z.number(),
  })
  .meta({ id: 'SessionSlowestHourDto' });

export const sessionStartsByDaySchema = z
  .object({
    person: z.array(z.number()).meta({ description: 'Started by you.' }),
    automation: z.array(z.number()),
    review: z.array(z.number()),
    bot: z.array(z.number()),
    failed: z
      .array(z.number())
      .meta({ description: 'Starts that failed, by the day they failed.' }),
  })
  .meta({ id: 'SessionStartsByDayDto' });

export const sessionAgentStartsSchema = z
  .object({
    agent: z.string().meta({ example: 'claude-code' }),
    started: z.number(),
    failed: z.number(),
  })
  .meta({ id: 'SessionAgentStartsDto' });

export const sessionPlaceCountSchema = z
  .object({
    place: z.enum(SESSION_PLACES),
    sessions: z.number(),
  })
  .meta({ id: 'SessionPlaceCountDto' });

export const sessionHostCountSchema = z
  .object({
    hostId: uuidSchema,
    sessions: z.number(),
    workingSeconds: z.number(),
  })
  .meta({ id: 'SessionHostCountDto' });

/** The figures a session, project or task row of the tab's table carries. */
export const sessionAnalyticsFiguresSchema = z
  .object({
    durationSeconds: z.number().meta({
      description:
        'Seconds of the range from the request (or the range’s start) to the close, the range’s end or now.',
    }),
    workingSeconds: z
      .number()
      .nullable()
      .optional()
      .meta({ description: 'Null when not measured.' }),
    blockedSeconds: z
      .number()
      .nullable()
      .optional()
      .meta({ description: 'Null when not measured.' }),
    restarts: z.number(),
    pullsFollowed: z.number(),
    attendedSeconds: z.number().meta({ description: 'Your attended seconds on it.' }),
    costUsd: z.number().nullable().optional().meta({
      description:
        'At API list prices, US dollars; null when no tokens were reported or none has a price.',
    }),
  })
  .meta({ id: 'SessionAnalyticsFiguresDto' });

/** `GET /analytics/sessions`: what the sessions did over a range of the reader's days. */
export const sessionAnalyticsResponseSchema = analyticsRangeResponseSchema
  .extend({
    totals: sessionAnalyticsTotalsSchema,
    workingByDay: z.array(z.number()).meta({ description: 'Seconds working per day.' }),
    blockedByDay: z.array(z.number()).meta({ description: 'Seconds blocked on you per day.' }),
    idleByDay: z.array(z.number()).meta({ description: 'Seconds at the prompt per day.' }),
    waitingByDay: z
      .array(sessionWaitingDaySchema)
      .meta({ description: 'Answer times of the waits that began each day.' }),
    slowestHour: sessionSlowestHourSchema
      .nullable()
      .optional()
      .meta({ description: 'Null with too few answers in any hour.' }),
    startsByDay: sessionStartsByDaySchema,
    agents: z.array(sessionAgentStartsSchema),
    places: z.array(sessionPlaceCountSchema),
    hosts: z
      .array(sessionHostCountSchema)
      .meta({ description: 'Cloud sessions run on no host and are not here.' }),
  })
  .meta({ id: 'SessionAnalyticsResponseDto' });
