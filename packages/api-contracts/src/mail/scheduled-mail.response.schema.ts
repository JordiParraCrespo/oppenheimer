import { SCHEDULED_MAIL_PAGE_DEFAULT } from '@oppenheimer/shared';
import { instantSchema, uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';
import { pageSchema } from '../common/index.js';

/** A message a bot will send from the caller's Gmail at a time, still waiting. */
export const scheduledMailResponseSchema = z
  .object({
    id: uuidSchema,
    accountEmail: z.string().meta({ description: 'The account it goes from.' }),
    recipients: z
      .array(z.string())
      .meta({ description: 'To, cc and bcc, as the card showed them.' }),
    subject: z.string(),
    scheduledFor: instantSchema.meta({ description: 'When it goes.' }),
    botId: uuidSchema
      .nullable()
      .meta({ description: 'The bot that scheduled it; null once that bot is deleted.' }),
  })
  .meta({ id: 'ScheduledMailResponseDto' });

export const scheduledMailPageMetaSchema = z
  .object({
    limit: z
      .number()
      .meta({ description: 'Sends per page, as asked for.', example: SCHEDULED_MAIL_PAGE_DEFAULT }),
    nextCursor: z.string().nullable().meta({
      description:
        'Send it back as `cursor` for the later sends after this page. Null on the last page.',
    }),
  })
  .meta({ id: 'ScheduledMailPageMetaDto' });

/** One page of the caller's scheduled mail, soonest first. */
export const scheduledMailPageResponseSchema = pageSchema(
  scheduledMailResponseSchema,
  scheduledMailPageMetaSchema,
).meta({ id: 'ScheduledMailPageResponseDto' });
