import { BOT_PROVIDERS, BOT_TURN_FAILURES, BOT_TURN_STATUSES } from '@oppenheimer/shared';
import { instantSchema, uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';

/** One of a subscription's usage windows. */
export const botPlanWindowSchema = z
  .object({
    usedPercent: z.number().meta({ description: 'The share of the window used, 0–100.' }),
    resetsAt: instantSchema.nullable(),
  })
  .meta({ id: 'BotPlanWindowDto' });

/** A subscription's usage windows as the turn's last answer said them. */
export const botTurnPlanLimitsSchema = z
  .object({
    fiveHour: botPlanWindowSchema.nullable().meta({ description: 'The 5-hour window.' }),
    sevenDay: botPlanWindowSchema.nullable().meta({ description: 'The weekly window.' }),
  })
  .meta({ id: 'BotTurnPlanLimitsDto' });

/** One turn: one message of yours and what the bot did with it. */
export const botTurnResponseSchema = z
  .object({
    id: uuidSchema,
    status: z.enum(BOT_TURN_STATUSES),
    provider: z.enum(BOT_PROVIDERS),
    steer: z.boolean().meta({
      description:
        'Sent as a steer: while it waits, the running turn takes its message at its next tool call. One the running turn never reached runs as its own turn.',
    }),
    model: z.string().meta({ description: 'The model it runs on, fixed when it was sent.' }),
    error: z.string().nullable().meta({ description: 'Why it failed; null otherwise.' }),
    failure: z.enum(BOT_TURN_FAILURES).nullable().meta({
      description:
        'What kind of failure it was, so a client can say whether sending it again can help; null unless it failed.',
    }),
    inputTokens: z.number(),
    outputTokens: z.number(),
    contextTokens: z.number().nullable().meta({
      description:
        "What the model's context held at the turn's last answer, in tokens; null before one.",
    }),
    contextWindow: z
      .number()
      .nullable()
      .meta({ description: "The model's context window, when the engine reported it." }),
    planLimits: botTurnPlanLimitsSchema.nullable().meta({
      description:
        "A subscription sign-in's usage windows (ChatGPT's) as the last answer said them; null on an API key.",
    }),
    cancelRequested: z
      .boolean()
      .meta({ description: 'Stop was pressed and the worker has not ended it yet.' }),
    createdAt: instantSchema,
    startedAt: instantSchema.nullable(),
    endedAt: instantSchema.nullable(),
  })
  .meta({ id: 'BotTurnResponseDto' });
