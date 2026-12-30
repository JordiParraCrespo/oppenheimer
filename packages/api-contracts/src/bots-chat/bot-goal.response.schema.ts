import { BOT_GOAL_PAUSE_REASONS } from '@oppenheimer/shared';
import { instantSchema, uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';

const botGoalPauseReasonSchema = z.enum(BOT_GOAL_PAUSE_REASONS).meta({ id: 'BotGoalPauseReason' });

/** A system's rate limit the goal's next turn waits out. */
export const botGoalWaitingResponseSchema = z
  .object({
    system: z
      .string()
      .meta({ description: 'The system limiting our requests ("Gmail", "GitHub").' }),
    until: instantSchema.meta({ description: 'When the goal goes on.' }),
  })
  .meta({ id: 'BotGoalWaitingResponseDto' });

/** Why a goal is paused, and since when (`BOT_GOAL_PAUSE_REASONS`). */
export const botGoalPausedResponseSchema = z
  .object({
    reason: botGoalPauseReasonSchema,
    note: z.string().nullable().meta({
      description: 'Why, in the bot’s or the reviewer’s words; null when only the reason says it.',
    }),
    at: instantSchema,
  })
  .meta({ id: 'BotGoalPausedResponseDto' });

/** The goal a bot set itself, open now. */
export const botGoalResponseSchema = z
  .object({
    id: uuidSchema,
    objective: z.string().meta({ description: 'What the bot keeps working toward, in its words.' }),
    continuations: z.number().meta({ description: 'The continuation turns queued so far.' }),
    limit: z.number().nullable().meta({
      description:
        'The continuation turns it may queue; null when it has no limit (every goal since 2026-11-09).',
    }),
    tokensUsed: z
      .number()
      .meta({ description: 'The tokens its turns have spent, input and output.' }),
    tokenBudget: z.number().nullable().meta({
      description: 'The tokens it may spend before it pauses; null when it has no budget.',
    }),
    paused: botGoalPausedResponseSchema
      .nullable()
      .meta({ description: 'Why it is paused; null while it runs. The owner resumes it.' }),
    createdAt: instantSchema,
    waiting: botGoalWaitingResponseSchema.nullable().meta({
      description:
        'A turn of the goal ended on a system’s rate limit, and its next decision waits until then; null when nothing holds it.',
    }),
  })
  .meta({ id: 'BotGoalResponseDto' });

/** `GET /bots/:id/goal`: the bot's goal, or none. */
export const botGoalStateResponseSchema = z
  .object({
    goal: botGoalResponseSchema.nullable().meta({ description: 'Null when the bot has no goal.' }),
  })
  .meta({ id: 'BotGoalStateResponseDto' });
