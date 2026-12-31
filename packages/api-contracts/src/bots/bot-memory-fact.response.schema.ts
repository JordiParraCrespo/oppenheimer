import { BOT_AUTHORS, BOT_MEMORY_SCOPES, BOT_MEMORY_TIERS } from '@oppenheimer/shared';
import { instantSchema, uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';
import { listPageMetaSchema, pageSchema } from '../common/index.js';

export const botMemoryFactResponseSchema = z
  .object({
    id: uuidSchema,
    content: z.string().meta({ example: 'Releases go out on Thursdays.' }),
    source: z.enum(BOT_AUTHORS).meta({ description: 'Who wrote it last.' }),
    tier: z.enum(BOT_MEMORY_TIERS).meta({
      description: '`profile`: in mind in every turn. `log`: kept to be looked up with `recall`.',
    }),
    scope: z.enum(BOT_MEMORY_SCOPES).meta({
      description:
        "`bot`: this bot's alone. `person`: about its owner, read by every bot of theirs in the workspace.",
    }),
    botId: uuidSchema.meta({
      description: 'The bot that keeps it; another bot of the same owner for a shared fact.',
    }),
    createdAt: instantSchema,
    updatedAt: instantSchema,
  })
  .meta({ id: 'BotMemoryFactResponseDto' });

/** One page of what a bot remembers, in the order asked for. */
export const botMemoryFactPageResponseSchema = pageSchema(
  botMemoryFactResponseSchema,
  listPageMetaSchema,
).meta({ id: 'BotMemoryFactPageResponseDto' });
