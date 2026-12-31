import { calendarDateSchema, uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';

const NO_COST_REASONS = ['none_completed', 'not_measured', 'no_price'] as const;

/** A duration's median and 75th percentile, in hours; null when nothing was measured. */
export const workDurationSchema = z
  .object({
    medianHours: z
      .number()
      .nullable()
      .optional()
      .meta({ description: 'Null when nothing was measured.' }),
    p75Hours: z
      .number()
      .nullable()
      .optional()
      .meta({ description: 'Null when nothing was measured.' }),
    count: z.number().meta({ description: 'How many durations the figures are of.' }),
  })
  .meta({ id: 'WorkDurationDto' });

export const workOnTimeSchema = z
  .object({
    onTime: z.number().meta({ description: 'Completed on or before the due date they had then.' }),
    withDueDate: z.number().meta({ description: 'Completed tasks that had a due date.' }),
  })
  .meta({ id: 'WorkOnTimeDto' });

export const workCostPerCompletedSchema = z
  .object({
    costUsd: z.number().nullable().optional().meta({
      description:
        'The range’s cost at API prices of the sessions on the tasks it completed, per task completed. Null when `reason` says why there is no figure.',
    }),
    reason: z.enum(NO_COST_REASONS).nullable().optional().meta({
      description:
        'Why there is no figure: nothing completed, no session on them reported tokens, or none of their models has a price. Null when there is one.',
    }),
  })
  .meta({ id: 'WorkCostPerCompletedDto' });

export const workStageWeekSchema = z
  .object({
    weekStart: z.string().meta({ description: 'The Monday the week starts on, `YYYY-MM-DD`.' }),
    todo: z.number().nullable().optional().meta({
      description: 'Median hours in To do of the tasks that left it that week. Null when none did.',
    }),
    doing: z
      .number()
      .nullable()
      .optional()
      .meta({ description: 'The same for Doing; null when none left it.' }),
    review: z
      .number()
      .nullable()
      .optional()
      .meta({ description: 'The same for Review; null when none left it.' }),
    moves: z
      .number()
      .meta({ description: 'How many moves out of a column the week’s medians are of.' }),
  })
  .meta({ id: 'WorkStageWeekDto' });

export const workMilestoneSchema = z
  .object({
    milestoneId: uuidSchema,
    name: z.string(),
    projectId: uuidSchema,
    done: z.number(),
    total: z.number(),
    targetDate: calendarDateSchema
      .nullable()
      .optional()
      .meta({ description: 'The day it should end; null when none is set.' }),
    projectedDate: calendarDateSchema.nullable().optional().meta({
      description: 'When it reaches 100% at the last four weeks’ pace; null with no pace.',
    }),
    late: z
      .boolean()
      .meta({ description: 'Projected past its target, or its target passed with work left.' }),
    pacePerWeek: z
      .number()
      .meta({ description: 'Tasks completed per week over the last four weeks.' }),
  })
  .meta({ id: 'WorkMilestoneDto' });

export const workTodoDaySchema = z
  .object({
    day: calendarDateSchema,
    planned: z.number().nullable().optional().meta({
      description: 'Tasks planned for the day or due that day; null before TODO days were logged.',
    }),
    done: z
      .number()
      .nullable()
      .optional()
      .meta({ description: 'Of those, done that day. Null when `planned` is.' }),
  })
  .meta({ id: 'WorkTodoDayDto' });

/** One project's or milestone's row of the table. */
export const workRowSchema = z
  .object({
    id: uuidSchema.meta({ description: 'The project’s or the milestone’s id.' }),
    name: z.string().nullable().optional().meta({
      description: 'A milestone’s name; null for a project, and for a milestone since deleted.',
    }),
    projectId: uuidSchema
      .nullable()
      .optional()
      .meta({ description: 'A milestone’s project; null for a project row.' }),
    completed: z.number(),
    cycleTime: workDurationSchema,
    reopened: z.number(),
    slipped: z
      .number()
      .meta({ description: 'Due dates moved later or off, and milestone targets moved.' }),
    attendedSeconds: z
      .number()
      .meta({ description: 'Your attended time on its sessions over the range, in seconds.' }),
    tokens: z.number().meta({ description: 'Its sessions’ tokens over the range.' }),
    costUsd: z
      .number()
      .nullable()
      .optional()
      .meta({ description: 'Its sessions’ cost at API prices; null when no tokens had a price.' }),
    costPerCompletedUsd: z.number().nullable().optional().meta({
      description:
        'That cost per task completed; null when nothing was completed or there is no cost.',
    }),
  })
  .meta({ id: 'WorkRowDto' });

export const workTilesSchema = z
  .object({
    completed: z.number(),
    created: z.number(),
    cycleTime: workDurationSchema.meta({ description: 'From creation to completion.' }),
    reopened: z.number(),
    blockedNow: z.number().meta({ description: 'Open tasks blocked now, whatever the range.' }),
    onTime: workOnTimeSchema,
    doneByAgents: z.number().meta({ description: 'Completions an agent made.' }),
    costPerCompleted: workCostPerCompletedSchema,
  })
  .meta({ id: 'WorkTilesDto' });

/** `GET /plan/analytics`: Analytics' Work tab over a range. */
export const workAnalyticsResponseSchema = z
  .object({
    from: calendarDateSchema,
    to: calendarDateSchema,
    timeZone: z.string().meta({ example: 'Europe/Madrid' }),
    projectId: uuidSchema
      .nullable()
      .optional()
      .meta({ description: 'The project the read was narrowed to; null for every project.' }),
    days: z.array(z.string()).meta({ description: 'Every day of the range, oldest first.' }),
    weeks: z.array(z.string()).meta({ description: 'The Mondays of the weeks the range touches.' }),
    tiles: workTilesSchema,
    createdByDay: z.array(z.number()).meta({ description: 'Per day, in the order of `days`.' }),
    completedByPersonByDay: z.array(z.number()),
    completedByAgentByDay: z.array(z.number()),
    stages: z
      .array(workStageWeekSchema)
      .meta({ description: 'Per week, in the order of `weeks`.' }),
    openMilestones: z.number().meta({
      description:
        'Milestones with tasks not all done, whatever the range; `GET /plan/analytics/milestones` lists them a page at a time.',
    }),
    todoMeasuredFrom: calendarDateSchema.nullable().optional().meta({
      description: 'The first day TODO days were logged in the workspace; null for none yet.',
    }),
    todo: z.array(workTodoDaySchema),
    projects: z.array(workRowSchema),
    milestoneRows: z.array(workRowSchema),
  })
  .meta({ id: 'WorkAnalyticsResponseDto' });
