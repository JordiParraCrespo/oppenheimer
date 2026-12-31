import { PLAN_TOKENS_MEASURED } from '@oppenheimer/shared/schemas/plan-stats';
import { calendarDateSchema, uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';

/** One model's tokens over the period. */
export const planStatsModelTokensSchema = z
  .object({
    model: z.string().nullable().optional().meta({
      description: 'The model the turns ran on; null when the agent did not say.',
      example: 'claude-sonnet-4-5',
    }),
    total: z.number().meta({ description: 'Input plus output tokens over the period.' }),
    byWeek: z.array(z.number()).meta({ description: 'Per week, in the order of `weeks`.' }),
  })
  .meta({ id: 'PlanStatsModelTokensDto' });

/** The headline numbers of one period. */
export const planStatsTotalsSchema = z
  .object({
    tasksCompleted: z.number(),
    tasksCreated: z.number(),
    tokens: z.number().nullable().optional().meta({
      description: 'Input plus output tokens of the turns that reported usage; null when none did.',
    }),
    costUsd: z.number().nullable().optional().meta({
      description:
        'What the turns cost, in US dollars: the agent’s own figure where it reported one, else the price table’s at API list prices; null when no turn reported usage.',
    }),
    pullRequestsMerged: z.number().nullable().optional().meta({
      description: 'Pull requests merged; null while pull requests are not counted on Plan.',
    }),
  })
  .meta({ id: 'PlanStatsTotalsDto' });

/** The current period: its totals and its series per week. */
export const planStatsPeriodSchema = planStatsTotalsSchema
  .extend({
    completedByWeek: z.array(z.number()),
    createdByWeek: z.array(z.number()),
    tokensByModel: z
      .array(planStatsModelTokensSchema)
      .nullable()
      .optional()
      .meta({ description: 'The model with most tokens first; null when no turn reported usage.' }),
    costByWeek: z.array(z.number()).nullable().optional().meta({
      description:
        'US dollars per week, in the order of `weeks`; null when no turn reported usage.',
    }),
  })
  .meta({ id: 'PlanStatsPeriodDto' });

/** One project's row in the table. */
export const planStatsProjectSchema = z
  .object({
    projectId: uuidSchema,
    tasksCompleted: z.number(),
    tokens: z.number().nullable().optional().meta({
      description:
        'Input plus output tokens; null when no turn in the period reported usage, whatever its project.',
    }),
    costUsd: z.number().nullable().optional().meta({
      description:
        'In US dollars; null when no turn in the period reported usage, whatever its project.',
    }),
    pullRequestsMerged: z
      .number()
      .nullable()
      .optional()
      .meta({ description: 'Null while pull requests are not counted on Plan.' }),
  })
  .meta({ id: 'PlanStatsProjectDto' });

export const planStatsResponseSchema = z
  .object({
    from: calendarDateSchema,
    to: calendarDateSchema,
    timeZone: z.string().meta({ example: 'Europe/Madrid' }),
    weeks: z.array(z.string()).meta({
      description:
        'The Mondays of the weeks the period touches, oldest first; every series follows them.',
    }),
    current: planStatsPeriodSchema,
    previous: planStatsTotalsSchema.nullable().optional().meta({
      description: 'The period of the same length just before `from`; null with `compare=false`.',
    }),
    previousFrom: calendarDateSchema
      .nullable()
      .optional()
      .meta({ description: 'The first day of the period before; null with `compare=false`.' }),
    previousTo: calendarDateSchema
      .nullable()
      .optional()
      .meta({ description: 'The last day of the period before; null with `compare=false`.' }),
    projects: z.array(planStatsProjectSchema).meta({
      description:
        'Projects with any activity in the period, the most tasks completed first, then by id.',
    }),
    tokensMeasured: z.enum(PLAN_TOKENS_MEASURED).meta({
      description:
        '`headless`: tokens and cost count the turns that report usage (headless ones); interactive turns in a terminal report none yet.',
    }),
  })
  .meta({ id: 'PlanStatsResponseDto' });
