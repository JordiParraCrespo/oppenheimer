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
    tokensByModel: z.array(planStatsModelTokensSchema).nullable().optional(),
    costByWeek: z.array(z.number()).nullable().optional(),
  })
  .meta({ id: 'PlanStatsPeriodDto' });

/** One project's row in the table. */
export const planStatsProjectSchema = z
  .object({
    projectId: uuidSchema,
    tasksCompleted: z.number(),
    tokens: z.number().nullable().optional(),
    costUsd: z.number().nullable().optional(),
    pullRequestsMerged: z.number().nullable().optional(),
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
      description: 'The period of the same length just before `from`; null without `compare`.',
    }),
    previousFrom: calendarDateSchema.nullable().optional(),
    previousTo: calendarDateSchema.nullable().optional(),
    projects: z.array(planStatsProjectSchema).meta({
      description:
        'Projects with any activity in the period, the most tasks completed first, then by id.',
    }),
    tokensMeasured: z.enum(['headless', 'none']).meta({
      description:
        '`headless`: tokens and cost count the turns that report usage (headless ones); interactive turns in a terminal report none yet.',
    }),
  })
  .meta({ id: 'PlanStatsResponseDto' });
