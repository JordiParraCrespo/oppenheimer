import { PLAN_LIMIT_WINDOWS } from '@oppenheimer/shared/protocol';
import { calendarDateSchema, uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';

const PACE_STATUSES = ['runsOut', 'doesNotRunOut', 'ranOut', 'notMeasured'] as const;

const PACE_GAPS = ['noReading', 'noReset', 'windowEnded', 'tooEarly', 'stale'] as const;

/** One account's window over the range. */
export const limitSeriesSchema = z
  .object({
    hostId: uuidSchema.meta({
      description: 'The host the agent ran on: an account, until accounts exist.',
    }),
    agent: z.string().meta({ example: 'claude-code' }),
    window: z.enum(PLAN_LIMIT_WINDOWS),
    values: z.array(z.number().nullable()).meta({
      description:
        'Percent used per bucket of `buckets`: the highest reading in it, or the level carried while the window lasts, 0 once it reset with nothing read since; null before the first reading and after now.',
    }),
    resets: z
      .array(z.number())
      .meta({ description: 'When a window reset in the range, epoch milliseconds.' }),
    windows: z.number().meta({ description: 'Windows live in the range.' }),
    windowsFull: z.number().meta({ description: 'Of them, those that reached 100%.' }),
    measuredFrom: z.number().nullable().optional().meta({
      description: 'Epoch milliseconds the curve is measured from; null with no reading.',
    }),
  })
  .meta({ id: 'LimitSeriesDto' });

/** One account's weekly window as of its last reading. */
export const limitPaceSchema = z
  .object({
    hostId: uuidSchema,
    agent: z.string(),
    status: z.enum(PACE_STATUSES),
    gap: z.enum(PACE_GAPS).nullable().optional().meta({
      description:
        'Why there is no pace: no reading, no reset time from the agent, the window ended after its last reading, under an hour into it, or a last reading so old that the pace would have used it all up by now. Null unless `status` is `notMeasured`.',
    }),
    usedPercent: z.number().nullable().optional().meta({
      description: 'Percent of the window used at the last reading; null with no reading.',
    }),
    observedAt: z
      .number()
      .nullable()
      .optional()
      .meta({ description: 'When it was last read, epoch milliseconds; null with no reading.' }),
    windowStartsAt: z.number().nullable().optional().meta({
      description:
        'Epoch milliseconds; null with no reading, with no reset time from the agent, and once the window has ended.',
    }),
    resetsAt: z.number().nullable().optional().meta({
      description:
        'Epoch milliseconds; null with no reading, and with no reset time from the agent.',
    }),
    perDay: z.number().nullable().optional().meta({
      description:
        'Percentage points a day; null when there is no pace, and once the window is used up.',
    }),
    projectedPercent: z.number().nullable().optional().meta({
      description:
        'The use at the reset at this pace; null when there is no pace, and once the window is used up.',
    }),
    runsOutAt: z.number().nullable().optional().meta({
      description:
        'When it reaches 100% at this pace, or when it did; epoch milliseconds. Null when there is no pace, and when it lasts until the reset.',
    }),
  })
  .meta({ id: 'LimitPaceDto' });

/** The plan's windows over a range. */
export const limitAnalyticsResponseSchema = z
  .object({
    from: calendarDateSchema,
    to: calendarDateSchema,
    timeZone: z.string(),
    days: z.array(z.string()),
    now: z.number().meta({ description: 'When it was read, epoch milliseconds.' }),
    buckets: z.array(z.number()).meta({ description: 'Each bucket’s start, epoch milliseconds.' }),
    series: z
      .array(limitSeriesSchema)
      .meta({ description: 'The 5-hour windows first, then the weekly.' }),
    pace: z
      .array(limitPaceSchema)
      .meta({ description: 'One per account reporting a weekly window.' }),
  })
  .meta({ id: 'LimitAnalyticsResponseDto' });
