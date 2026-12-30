import { instantSchema, uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';

/** The loop a bot runs, open now (`/loop`). */
export const botLoopResponseSchema = z
  .object({
    id: uuidSchema,
    prompt: z.string().meta({ description: 'What each run does.' }),
    intervalMinutes: z
      .number()
      .nullable()
      .meta({ description: 'Minutes between runs; null when the bot says when it runs next.' }),
    runs: z
      .number()
      .meta({ description: 'The runs so far, the message that set it being the first.' }),
    nextRunAt: instantSchema
      .nullable()
      .meta({ description: 'When the next run is due; null while a self-paced run has not said.' }),
    expiresAt: instantSchema.meta({ description: 'When it ends on its own.' }),
    createdAt: instantSchema,
  })
  .meta({ id: 'BotLoopResponseDto' });

/** `GET /bots/:id/loop`: the bot's loop, or none. */
export const botLoopStateResponseSchema = z
  .object({
    loop: botLoopResponseSchema.nullable().meta({ description: 'Null when the bot has no loop.' }),
  })
  .meta({ id: 'BotLoopStateResponseDto' });
