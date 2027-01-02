import { BOT_AUTHORS, BOT_DOCUMENT_NAMES } from '@oppenheimer/shared';
import { instantSchema, uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';

export const botDocumentResponseSchema = z
  .object({
    name: z.enum(BOT_DOCUMENT_NAMES).meta({ description: '`SOUL.md` or `INSTRUCTIONS.md`.' }),
    content: z.string().meta({ example: '# Soul\n\nYou are Feynman.' }),
    revision: z.number().meta({
      description: 'Goes up on every saved change. Send it back as `baseRevision` to save over it.',
      example: 3,
    }),
    updatedBy: z.enum(BOT_AUTHORS),
    updatedByUserId: uuidSchema.nullable().meta({
      description:
        'The person who last wrote it; null when the bot did, and once that account is deleted.',
    }),
    updatedAt: instantSchema,
  })
  .meta({ id: 'BotDocumentResponseDto' });
