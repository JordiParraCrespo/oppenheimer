import { BOT_NOTICE_TEXT_MAX } from '@oppenheimer/shared';
import { instantSchema, uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';
import { listPageMetaSchema, pageSchema } from '../common/index.js';

/** A bot's latest notice, read across the workspace's bots (the Inbox). */
export const workspaceBotNoticeResponseSchema = z
  .object({
    id: uuidSchema.meta({
      description: 'The notice: a new id with each notice, so a mark on one never hides the next.',
    }),
    botId: uuidSchema.meta({ description: 'The bot that sent it.' }),
    botName: z.string().meta({ description: "The bot's name, as the console shows it." }),
    text: z
      .string()
      .max(BOT_NOTICE_TEXT_MAX)
      .meta({ description: 'The line, as the bot wrote it.' }),
    at: instantSchema.meta({ description: 'When it came.' }),
  })
  .meta({ id: 'WorkspaceBotNoticeResponseDto' });

/** One page of a workspace’s bot notices, newest first. */
export const workspaceBotNoticePageResponseSchema = pageSchema(
  workspaceBotNoticeResponseSchema,
  listPageMetaSchema,
).meta({ id: 'WorkspaceBotNoticePageResponseDto' });
