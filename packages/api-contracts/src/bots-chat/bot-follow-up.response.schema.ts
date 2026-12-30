import {
  BOT_CHECK_BACK_ABOUT_MAX,
  BOT_FOLLOW_UP_CONDITION_MAX,
  BOT_FOLLOW_UP_EVIDENCE_MAX,
  BOT_FOLLOW_UP_NOTIFY,
  BOT_FOLLOW_UP_OUTCOMES,
  BOT_FOLLOW_UP_STATE_MAX,
  BOT_FOLLOW_UP_STATUSES,
} from '@oppenheimer/shared';
import { instantSchema, uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';
import { pageSchema } from '../common/index.js';
import { botListPageMetaSchema } from './bot-list-page-meta.response.schema.js';

/** A follow-up a bot promised with `check_back`, and where its checks stand. */
export const botFollowUpResponseSchema = z
  .object({
    id: uuidSchema,
    target: z
      .string()
      .max(BOT_CHECK_BACK_ABOUT_MAX)
      .meta({ description: 'What the bot looks at, in its words.' }),
    condition: z
      .string()
      .max(BOT_FOLLOW_UP_CONDITION_MAX)
      .nullable()
      .meta({ description: 'What counts as done; null when the bot named none.' }),
    notify: z.enum(BOT_FOLLOW_UP_NOTIFY).meta({
      description:
        'When the person hears: at every verified change and the end, at the end only, or only on success.',
    }),
    status: z.enum(BOT_FOLLOW_UP_STATUSES),
    looks: z.number().meta({ description: 'How many timed checks ran.' }),
    nextCheckAt: instantSchema
      .nullable()
      .meta({ description: 'When the next check, or the expiry, is due; null once it ended.' }),
    deadlineAt: instantSchema,
    lastCheckedAt: instantSchema.nullable().meta({ description: 'Null until the first check.' }),
    lastOutcome: z.enum(BOT_FOLLOW_UP_OUTCOMES).nullable().meta({
      description:
        'What the newest check found; `unverified` when it could not read the source. Null until the first check.',
    }),
    lastVerifiedState: z.string().max(BOT_FOLLOW_UP_STATE_MAX).nullable().meta({
      description:
        'The newest state a check verified; a check that could not verify leaves it. Null while none could.',
    }),
    lastVerifiedAt: instantSchema
      .nullable()
      .meta({ description: 'When a check last saw the state for itself; null until one does.' }),
    evidence: z
      .string()
      .max(BOT_FOLLOW_UP_EVIDENCE_MAX)
      .nullable()
      .meta({ description: 'What the check that found it done saw; null until one does.' }),
    createdAt: instantSchema,
    endedAt: instantSchema.nullable().meta({ description: 'Null while it is active.' }),
  })
  .meta({ id: 'BotFollowUpResponseDto' });

export const botFollowUpPageMetaSchema = botListPageMetaSchema
  .extend({
    total: z.number().int().meta({
      description:
        'How many follow-ups the bot has in the asked `status` (all of them when none is), on every page alike.',
      example: 4,
    }),
  })
  .meta({ id: 'BotFollowUpPageMetaDto' });

/** One page of a bot's follow-ups, newest first. */
export const botFollowUpPageResponseSchema = pageSchema(
  botFollowUpResponseSchema,
  botFollowUpPageMetaSchema,
).meta({ id: 'BotFollowUpPageResponseDto' });
