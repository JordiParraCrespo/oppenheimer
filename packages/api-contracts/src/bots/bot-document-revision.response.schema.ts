import { BOT_AUTHORS, BOT_DOCUMENT_NAMES, BOT_REVISIONS_PAGE_DEFAULT } from '@oppenheimer/shared';
import { instantSchema, uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';
import { pageSchema } from '../common/index.js';

export const botDocumentRevisionResponseSchema = z
  .object({
    id: uuidSchema,
    name: z.enum(BOT_DOCUMENT_NAMES),
    revision: z
      .number()
      .meta({ description: 'Revision 1 is the one the bot was created with.', example: 2 }),
    content: z.string(),
    author: z.enum(BOT_AUTHORS),
    authorUserId: uuidSchema.nullable().meta({
      description:
        'The person who wrote it; null when the bot did, and once that account is deleted.',
    }),
    note: z.string().meta({ description: 'What the writer said about the change; may be empty.' }),
    revertedFrom: z
      .number()
      .nullable()
      .meta({ description: 'The revision whose content this one restored, when it is a revert.' }),
    createdAt: instantSchema,
  })
  .meta({ id: 'BotDocumentRevisionResponseDto' });

export const botDocumentRevisionPageMetaSchema = z
  .object({
    limit: z.number().meta({
      description: 'Revisions per page, as asked for.',
      example: BOT_REVISIONS_PAGE_DEFAULT,
    }),
    nextCursor: z.string().nullable().meta({
      description:
        'Send it back as `cursor`, for the same document, for the older revisions after this page. Null on the last page.',
    }),
  })
  .meta({ id: 'BotDocumentRevisionPageMetaDto' });

export const botDocumentRevisionPageResponseSchema = pageSchema(
  botDocumentRevisionResponseSchema,
  botDocumentRevisionPageMetaSchema,
).meta({ id: 'BotDocumentRevisionPageResponseDto' });
