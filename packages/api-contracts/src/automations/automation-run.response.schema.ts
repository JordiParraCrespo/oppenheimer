import {
  AUTOMATION_OVERLAP_POLICIES,
  AUTOMATION_RUN_CAUSES,
  AUTOMATION_RUN_OUTCOMES,
  AUTOMATION_RUN_STATUSES,
  AUTOMATION_SKIP_REASONS,
} from '@oppenheimer/shared/automations';
import { instantSchema, uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';

export const runCauseResponseSchema = z
  .object({
    label: z.string().meta({ example: 'Pull request opened' }),
    text: z.string().meta({ example: 'Harden API config loading' }),
    ref: z.string().optional().meta({ example: 'acme/xrp-mobile#124' }),
    actor: z.string().optional().meta({ example: 'jordiparra' }),
    url: z.string().optional(),
    eventType: z.string().meta({ description: 'The catalog event, or `schedule` / `manual`.' }),
  })
  .meta({ id: 'RunCauseResponseDto' });

export const runTurnResponseSchema = z
  .object({
    state: z.enum([
      'queued',
      'in_progress',
      'requires_action',
      'completed',
      'failed',
      'cancelled',
      'expired',
    ]),
    exitCode: z.number().nullable().optional().meta({
      description:
        'The agent’s exit code; null until its end is reported with one, which a turn typed into the terminal never is.',
    }),
    result: z
      .string()
      .nullable()
      .optional()
      .meta({ description: 'The agent’s final message. Null when none was reported.' }),
    failureDetail: z.string().nullable().optional().meta({
      description:
        'What went wrong in the session; null when nothing did, or no detail was reported.',
    }),
    costUsd: z
      .number()
      .nullable()
      .optional()
      .meta({ description: 'The agent’s own estimate. Null when it reported none.' }),
    permissionDenials: z.number(),
    prompt: z
      .string()
      .nullable()
      .optional()
      .meta({ description: 'The prompt the agent was given. Null when it was not recorded.' }),
  })
  .meta({ id: 'RunTurnResponseDto' });

export const automationRunResponseSchema = z
  .object({
    id: uuidSchema,
    automationId: uuidSchema,
    automationName: z
      .string()
      .meta({ description: 'The automation’s name, kept when it is deleted.' }),
    automationDeleted: z
      .boolean()
      .meta({ description: 'The automation was deleted; the list reads “Deleted automation”.' }),
    projectId: uuidSchema
      .nullable()
      .meta({ description: 'Null for a bot routine’s run, which belongs to no project.' }),
    status: z.enum(AUTOMATION_RUN_STATUSES),
    outcome: z
      .enum(AUTOMATION_RUN_OUTCOMES)
      .meta({ description: 'What became of the firing before a session.' }),
    skipReason: z
      .enum(AUTOMATION_SKIP_REASONS)
      .nullable()
      .optional()
      .meta({ description: 'Why it was skipped; null when it was not.' }),
    cause: z.enum(AUTOMATION_RUN_CAUSES),
    causeSummary: runCauseResponseSchema,
    title: z.string().meta({ example: 'Review #124 · Harden API config loading' }),
    sessionId: uuidSchema.nullable().optional().meta({
      description:
        'The session it started; null while queued, when it started none, and for a bot routine’s run.',
    }),
    branch: z.string().nullable().optional().meta({
      description:
        'The session’s working branch. Null while it has no checkout, and for a run with no session.',
    }),
    revisionNumber: z.number(),
    agent: z
      .string()
      .nullable()
      .meta({ description: 'Null for a bot routine’s run: the bot’s own provider runs it.' }),
    model: z.string().nullable().optional().meta({
      description:
        'The model its revision names; null for the agent’s default, and for a bot routine’s run.',
    }),
    hostId: uuidSchema
      .nullable()
      .meta({ description: 'Null for a bot routine’s run, which starts no session.' }),
    createdAt: instantSchema,
    scheduledFor: instantSchema
      .nullable()
      .optional()
      .meta({ description: 'The slot it was due at; null when no schedule fired it.' }),
    dispatchedAt: instantSchema.nullable().optional().meta({
      description: 'When it started its session or its bot’s turn; null while it has not.',
    }),
    startedAt: instantSchema.nullable().optional().meta({
      description: 'When the agent began; null until it has, and for a run with no session.',
    }),
    endedAt: instantSchema.nullable().optional().meta({
      description: 'When the agent finished; null until it has, and for a run with no session.',
    }),
    durationMs: z.number().nullable().optional().meta({ description: 'Milliseconds, once ended.' }),
    turn: runTurnResponseSchema.nullable().optional().meta({
      description:
        'What the agent made of the prompt; null until its session has a turn, and for a run with no session.',
    }),
  })
  .meta({ id: 'AutomationRunResponseDto' });

export const runStatusCountsResponseSchema = z
  .object({
    all: z.number(),
    completed: z.number(),
    failed: z.number(),
    running: z
      .number()
      .meta({ description: 'Queued and running together, as the Running tab shows them.' }),
  })
  .meta({ id: 'RunStatusCountsResponseDto' });

export const runHistoryDayResponseSchema = z
  .object({
    date: z
      .string()
      .meta({ description: 'The local calendar day, `YYYY-MM-DD`.', example: '2026-09-25' }),
    succeeded: z.number().meta({
      description: 'Runs that did not fail, running ones included, as the chart counts them.',
    }),
    failed: z.number(),
  })
  .meta({ id: 'RunHistoryDayResponseDto' });

export const runHistoryResponseSchema = z
  .object({
    days: z.array(runHistoryDayResponseSchema).meta({ description: 'Oldest first, today last.' }),
    succeeded: z.number(),
    failed: z.number(),
    total: z.number(),
    timezone: z.string().meta({ example: 'Europe/Madrid' }),
  })
  .meta({ id: 'RunHistoryResponseDto' });

export const triggerPreviewMatchResponseSchema = z
  .object({
    repository: z.string().meta({ example: 'acme/xrp-mobile' }),
    ref: z.string().optional().meta({ example: '#124' }),
    title: z.string().optional(),
    actor: z.string().optional().meta({ example: 'jordiparra' }),
    url: z.string().optional(),
    occurredAt: instantSchema,
  })
  .meta({ id: 'TriggerPreviewMatchResponseDto' });

export const triggerPreviewResponseSchema = z
  .object({
    count: z
      .number()
      .meta({ description: 'How many stored events the card matches in the window.' }),
    days: z.number(),
    matches: z
      .array(triggerPreviewMatchResponseSchema)
      .meta({ description: 'The two most recent.' }),
  })
  .meta({ id: 'TriggerPreviewResponseDto' });

export const automationSettingsResponseSchema = z
  .object({
    maxRunsPerAutomationHour: z.number(),
    maxRunsPerWorkspaceHour: z.number(),
    liveRunsPerHost: z.number(),
    overlap: z.enum(AUTOMATION_OVERLAP_POLICIES),
    staleTtlSeconds: z.number(),
    missedGraceSeconds: z.number(),
    maxRunSeconds: z.number(),
  })
  .meta({ id: 'AutomationSettingsResponseDto' });
