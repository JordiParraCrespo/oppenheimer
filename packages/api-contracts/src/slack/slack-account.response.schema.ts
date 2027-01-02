import { SLACK_ACCOUNT_STATUSES } from '@oppenheimer/shared';
import { instantSchema, uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';
import { listPageMetaSchema, pageSchema } from '../common/index.js';

/** A bot's connected Slack app, as its settings show it. Never its token or signing secret. */
export const slackAccountResponseSchema = z
  .object({
    id: uuidSchema,
    botId: uuidSchema.meta({ description: 'The Oppenheimer bot the app is.' }),
    status: z.enum(SLACK_ACCOUNT_STATUSES).meta({
      description:
        '`connected` answers; `revoked` is a token Slack refused (the app was uninstalled, or the token rotated), until it is connected again.',
    }),
    statusReason: z
      .string()
      .nullable()
      .meta({ description: 'Why it is revoked, in Slack’s words. Null while it is connected.' }),
    teamId: z
      .string()
      .meta({ description: 'The Slack workspace the app is installed in.', example: 'T0123ABCD' }),
    teamName: z.string().meta({ example: 'Acme' }),
    botUserId: z.string().meta({ description: 'The app’s bot user.', example: 'U0123ABCD' }),
    botName: z.string().meta({ example: 'juno' }),
    tokenHint: z
      .string()
      .meta({ description: 'The bot token’s last characters.', example: 'x9Qa' }),
    ownerLinked: z.boolean().meta({
      description: 'Whether the owner’s Slack user is recorded, by the one-time `link` code.',
    }),
    linkedAt: instantSchema.meta({ description: 'When it was first connected.' }),
  })
  .meta({ id: 'SlackAccountResponseDto' });

/** One page of a person’s Slack apps, oldest first. */
export const slackAccountPageResponseSchema = pageSchema(
  slackAccountResponseSchema,
  listPageMetaSchema,
).meta({ id: 'SlackAccountPageResponseDto' });
