import { instantSchema, uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';

/** A bot's latest dream. */
export const botMemoryDreamResponseSchema = z
  .object({
    id: uuidSchema,
    factsBefore: z
      .number()
      .meta({ description: 'The facts it rewrote: those the bot wrote itself' }),
    factsAfter: z.number().meta({ description: 'The facts it wrote in their place' }),
    note: z
      .string()
      .nullable()
      .meta({ description: 'What it changed, in its words; null when it said nothing' }),
    createdAt: instantSchema,
    undoneAt: instantSchema
      .nullable()
      .meta({ description: 'When the owner undid it; null while it stands' }),
  })
  .meta({ id: 'BotMemoryDreamResponseDto' });

/** `GET /bots/:id/memory/dream`. */
export const botMemoryDreamStateResponseSchema = z
  .object({
    latest: botMemoryDreamResponseSchema
      .nullable()
      .meta({ description: 'The newest dream; null until the first.' }),
    pending: z.boolean().meta({
      description:
        'Whether a dream its owner asked for (Tidy now) is under way: from the ask until its job ends, ten minutes at most.',
    }),
  })
  .meta({ id: 'BotMemoryDreamStateResponseDto' });
