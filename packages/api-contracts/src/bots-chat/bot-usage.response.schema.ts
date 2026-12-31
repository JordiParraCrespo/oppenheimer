import { BOT_MODEL_CALL_PURPOSES, BOT_PROVIDERS } from '@oppenheimer/shared';
import { instantSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';

/** Tokens spent, cache reads and writes as part of the input. */
export const botTokenCountsResponseSchema = z
  .object({
    inputTokens: z.number().meta({ description: 'Every token sent, cached or not.' }),
    outputTokens: z.number(),
    cacheReadTokens: z
      .number()
      .meta({ description: 'How much of the input was read from the prompt cache.' }),
    cacheWriteTokens: z
      .number()
      .meta({ description: 'How much of the input was written to the prompt cache.' }),
  })
  .meta({ id: 'BotTokenCountsResponseDto' });

export const botUsageModelResponseSchema = botTokenCountsResponseSchema
  .extend({
    provider: z.enum(BOT_PROVIDERS),
    model: z.string(),
    turns: z.number().meta({ description: 'The turns that ran on this model.' }),
  })
  .meta({ id: 'BotUsageModelResponseDto' });

export const botUsageBackgroundResponseSchema = botTokenCountsResponseSchema
  .extend({
    purpose: z.enum(BOT_MODEL_CALL_PURPOSES).meta({
      description:
        "Why the bot called its model outside a turn: a goal's review, the conversation's summary, a review of the owner's rules, or a dream of its memory.",
    }),
    calls: z.number(),
  })
  .meta({ id: 'BotUsageBackgroundResponseDto' });

/** `GET /bots/:id/usage`: what the bot's chat has spent (`/usage`). */
export const botUsageResponseSchema = z
  .object({
    since: instantSchema.nullable().meta({
      description:
        "When the chat's first turn was sent; null before one. Clearing the chat starts again.",
    }),
    turns: z.number().meta({ description: 'The turns that ran, whatever they ended as.' }),
    activeMs: z.number().meta({ description: 'How long they worked, summed, in milliseconds.' }),
    models: z
      .array(botUsageModelResponseSchema)
      .meta({ description: 'Its turns by model, most spent first.' }),
    background: z.array(botUsageBackgroundResponseSchema),
  })
  .meta({ id: 'BotUsageResponseDto' });
