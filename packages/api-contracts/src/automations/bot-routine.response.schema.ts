import {
  AUTOMATION_PAUSED_REASONS,
  AUTOMATION_RUN_CAUSES,
  AUTOMATION_RUN_STATUSES,
  AUTOMATION_SKIP_REASONS,
  AUTOMATION_STATUSES,
  ROUTINE_NOTICE_OUTCOMES,
  ROUTINE_RUN_REPORTS,
} from '@oppenheimer/shared/automations';
import { instantSchema, uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';
import {
  automationRunSummaryResponseSchema,
  automationTriggerResponseSchema,
} from './automation.response.schema.js';
import { routineWebhookResponseSchema } from './routine-webhook.response.schema.js';

/**
 * One run of a routine as its card's history reads it: whether it ran, how its
 * turn ended for the person, and what became of the notices it sent, each its
 * own field. Nothing the event or the bot said is carried.
 */
export const botRoutineRunResponseSchema = z
  .object({
    id: uuidSchema,
    status: z.enum(AUTOMATION_RUN_STATUSES),
    skipReason: z
      .enum(AUTOMATION_SKIP_REASONS)
      .nullable()
      .optional()
      .meta({ description: 'Why it was skipped; null when it was not.' }),
    cause: z.enum(AUTOMATION_RUN_CAUSES),
    report: z.enum(ROUTINE_RUN_REPORTS).nullable().optional().meta({
      description:
        'A completed turn: `replied` when it wrote in the chat, `quiet` when it wrote nothing. Null otherwise.',
    }),
    notice: z.enum(ROUTINE_NOTICE_OUTCOMES).nullable().optional().meta({
      description:
        '`sent` once an Inbox notice was stored, `failed` when every one it tried was refused; null when it sent none.',
    }),
    createdAt: instantSchema,
  })
  .meta({ id: 'BotRoutineRunResponseDto' });

/**
 * One of a bot's routines as its Routines tab reads it: what it is told, when
 * it runs, whether it is on, and how it last went.
 * Where and how it runs are its bot's, so it has no host, agent or project.
 */
export const botRoutineResponseSchema = z
  .object({
    id: uuidSchema,
    botId: uuidSchema.meta({ description: 'The bot that runs it.' }),
    name: z.string().meta({ example: 'Morning PR digest' }),
    prompt: z.string().meta({ description: 'What the bot is told each time it runs.' }),
    status: z.enum(AUTOMATION_STATUSES).meta({
      description: '`running` while a run is queued or its turn runs, else `active` or `paused`.',
    }),
    pausedReason: z
      .enum(AUTOMATION_PAUSED_REASONS)
      .nullable()
      .optional()
      .meta({ description: 'Why it is paused; null while it is not.' }),
    nextRunAt: instantSchema.nullable().optional().meta({
      description: 'The earliest next slot of its schedules. Null when paused or event-only.',
    }),
    triggers: z.array(automationTriggerResponseSchema),
    lastRun: automationRunSummaryResponseSchema
      .nullable()
      .optional()
      .meta({ description: 'Its latest run over the listed window; null when it has none.' }),
    recentRuns: z.array(botRoutineRunResponseSchema).meta({
      description:
        'Its latest runs over the listed window, newest first, at most six: skipped and expired ones included.',
    }),
    webhook: routineWebhookResponseSchema.nullable().optional().meta({
      description:
        'Its webhook URL, once one is issued; null without one. Only a routine with a webhook trigger can have one.',
    }),
    createdAt: instantSchema,
    updatedAt: instantSchema,
  })
  .meta({ id: 'BotRoutineResponseDto' });
