import {
  BOT_ACTIVE_TURN_STATUSES,
  BOT_DECISION_KINDS,
  BOT_TURN_FAILURES,
  BOT_TURN_ORIGINS,
  BOT_TURN_STATUSES,
} from '@oppenheimer/shared';
import { AUTOMATION_SKIP_REASONS } from '@oppenheimer/shared/automations';
import { calendarDateSchema, uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';

const SKIP_REASONS = [...AUTOMATION_SKIP_REASONS, 'expired'];

/** The range's headline figures. */
export const botAnalyticsTotalsSchema = z
  .object({
    turns: z
      .number()
      .meta({ description: 'Bot turns that ended in the range, however they ended.' }),
    completed: z.number(),
    cancelled: z.number(),
    failed: z.number(),
    endedWell: z.number().nullable().optional().meta({
      description: 'Completed turns over every turn that ended, 0 to 1; null when none ended.',
    }),
    tokens: z.number().meta({
      description: 'Tokens the bots spent, in turns and outside them: input, output and cache.',
    }),
    costUsd: z.number().nullable().optional().meta({
      description: 'What those tokens cost at API prices; null when none of them has a price.',
    }),
    unpricedTokens: z
      .number()
      .meta({ description: 'Tokens of models with no price, left out of the cost.' }),
    unpricedModels: z.array(z.string()),
    toolCalls: z.number(),
    toolErrors: z.number().meta({ description: 'Tool calls that answered with an error.' }),
    approvalsAsked: z.number().meta({ description: 'Permission cards the bots put to you.' }),
    approvalsApproved: z
      .number()
      .meta({ description: 'Of those, approved (a call approved that then failed included).' }),
    questionsAsked: z
      .number()
      .meta({ description: 'Cards of questions and forms the bots put to you.' }),
    decided: z
      .number()
      .meta({ description: 'Cards you answered: neither expired nor cleared with the chat.' }),
    decideMedianMs: z.number().nullable().optional().meta({
      description: 'Median milliseconds from a card asked to your answer; null when none decided.',
    }),
    decideP75Ms: z
      .number()
      .nullable()
      .optional()
      .meta({ description: 'The 75th percentile. Null when none was decided.' }),
    goalsEnded: z
      .number()
      .meta({ description: 'Goals that ended in the range, however they ended.' }),
    goalsMet: z.number(),
    automationRuns: z
      .number()
      .meta({ description: 'Runs of every automation, bots’ and sessions’, that fired.' }),
    automationRunsSkipped: z.number(),
    automationRunsFailed: z.number(),
    artifactsKept: z
      .number()
      .meta({ description: 'Artifacts made in the range that the workspace still keeps.' }),
  })
  .meta({ id: 'BotAnalyticsTotalsDto' });

export const botAnalyticsWokeSchema = z
  .object({
    origin: z.enum(BOT_TURN_ORIGINS),
    turns: z.array(z.number()).meta({ description: 'Turns per day of `days`.' }),
  })
  .meta({ id: 'BotAnalyticsWokeDto' });

export const botAnalyticsEndingSchema = z
  .object({
    status: z.enum(BOT_TURN_STATUSES).exclude(BOT_ACTIVE_TURN_STATUSES),
    failure: z
      .enum(BOT_TURN_FAILURES)
      .nullable()
      .optional()
      .meta({ description: 'Why the turns failed; null for any status but `failed`.' }),
    turns: z.number(),
  })
  .meta({ id: 'BotAnalyticsEndingDto' });

export const botAnalyticsWaitingSchema = z
  .object({
    botId: uuidSchema,
    botName: z
      .string()
      .nullable()
      .optional()
      .meta({ description: 'Null for a bot the workspace no longer has.' }),
    kind: z.enum(BOT_DECISION_KINDS),
    tool: z
      .string()
      .meta({ description: 'The tool that asked; a card of questions or a form is its own.' }),
    asked: z.number(),
    approved: z.number(),
    decided: z.number(),
    medianDecideMs: z.number().nullable().optional().meta({
      description:
        'Median milliseconds from a card asked to your answer; null when none was decided.',
    }),
    p75DecideMs: z
      .number()
      .nullable()
      .optional()
      .meta({ description: 'The 75th percentile of the same; null when none was decided.' }),
    alwaysApproved: z.boolean().meta({
      description:
        'A permission approved every time, often enough to be a candidate for "auto", of a tool the person can allow (never one decided call by call).',
    }),
  })
  .meta({ id: 'BotAnalyticsWaitingDto' });

export const botAnalyticsRunsByDaySchema = z
  .object({
    dispatched: z.array(z.number()),
    skipped: z.array(z.number()),
    failed: z.array(z.number()),
  })
  .meta({ id: 'BotAnalyticsRunsByDayDto' });

export const botAnalyticsSkipSchema = z
  .object({
    reason: z.enum(SKIP_REASONS),
    runs: z.number(),
  })
  .meta({ id: 'BotAnalyticsSkipDto' });

export const botAnalyticsAutomationSchema = z
  .object({
    automationId: uuidSchema,
    name: z.string(),
    target: z.enum(['bot', 'session']),
    botId: uuidSchema
      .nullable()
      .optional()
      .meta({ description: 'The bot it wakes; null for an automation that starts sessions.' }),
    deleted: z.boolean(),
    dispatched: z.number(),
    skipped: z.number(),
    failed: z.number(),
    skips: z
      .array(botAnalyticsSkipSchema)
      .meta({ description: 'Why its runs were skipped, most first.' }),
  })
  .meta({ id: 'BotAnalyticsAutomationDto' });

export const botAnalyticsRowSchema = z
  .object({
    botId: uuidSchema,
    name: z
      .string()
      .nullable()
      .optional()
      .meta({ description: 'Null for a bot the workspace no longer has.' }),
    turns: z.number(),
    completed: z.number(),
    endedWell: z.number().nullable().optional().meta({
      description: 'Completed turns over every turn that ended, 0 to 1; null when none ended.',
    }),
    tokens: z.number(),
    costUsd: z
      .number()
      .nullable()
      .optional()
      .meta({ description: 'At API prices; null when none of its tokens has a price.' }),
    unpricedTokens: z.number(),
    toolCalls: z.number(),
    asked: z
      .number()
      .meta({ description: 'Cards it put to you: permissions, questions and forms.' }),
    turnMedianMs: z
      .number()
      .nullable()
      .optional()
      .meta({ description: 'Median milliseconds its turns ran; null when none ran.' }),
    turnP75Ms: z
      .number()
      .nullable()
      .optional()
      .meta({ description: 'The 75th percentile of the same; null when none ran.' }),
  })
  .meta({ id: 'BotAnalyticsRowDto' });

export const botAnalyticsResponseSchema = z
  .object({
    from: calendarDateSchema,
    to: calendarDateSchema,
    timeZone: z.string(),
    days: z
      .array(z.string())
      .meta({ description: 'Every day of the range; every `…ByDay` follows it.' }),
    bots: z.number().meta({ description: 'Bots the workspace has now.' }),
    totals: botAnalyticsTotalsSchema,
    wokeByDay: z.array(botAnalyticsWokeSchema).meta({
      description: 'Turns per day by what woke the bot; an origin with no turn is left out.',
    }),
    endings: z
      .array(botAnalyticsEndingSchema)
      .meta({ description: 'Completed, cancelled, then failed by reason, most first.' }),
    waiting: z
      .array(botAnalyticsWaitingSchema)
      .meta({ description: 'Each bot’s cards by tool, most asked first.' }),
    runsByDay: botAnalyticsRunsByDaySchema,
    automations: z.array(botAnalyticsAutomationSchema).meta({ description: 'Most runs first.' }),
    rows: z.array(botAnalyticsRowSchema).meta({ description: 'Each bot with turns, most first.' }),
  })
  .meta({ id: 'BotAnalyticsResponseDto' });
