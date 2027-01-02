import { INBOX_REPORT_IMAGE_MIME_TYPES, INBOX_REPORT_STATUSES } from '@oppenheimer/shared';
import { absoluteUrlSchema, instantSchema, uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';
import { pageSchema } from '../common/index.js';

/** A picture a report carries; its bytes are read at `…/images/:imageId/content`. */
export const inboxReportImageResponseSchema = z
  .object({
    id: uuidSchema,
    mimeType: z
      .enum(INBOX_REPORT_IMAGE_MIME_TYPES)
      .meta({ description: 'Judged by the file’s bytes.' }),
    sizeBytes: z.number().int(),
    name: z.string().meta({ description: 'The file’s name as it was sent; only shown.' }),
  })
  .meta({ id: 'InboxReportImageResponseDto' });

/** A report sent to the workspace's Inbox, and the answer once it has one. */
export const inboxReportResponseSchema = z
  .object({
    id: uuidSchema,
    title: z.string(),
    body: z.string().meta({ description: 'Empty when the report has none.' }),
    source: z
      .string()
      .meta({ description: 'Who sent it, in the sender’s own words; empty when not said.' }),
    link: absoluteUrlSchema
      .nullable()
      .meta({ description: 'Where the problem can be seen. Null when the report gave none.' }),
    images: z.array(inboxReportImageResponseSchema),
    status: z.enum(INBOX_REPORT_STATUSES),
    answer: z
      .string()
      .nullable()
      .meta({ description: 'What the person answered; null while the report is open.' }),
    answeredAt: instantSchema
      .nullable()
      .meta({ description: 'When it was answered; null while it is open.' }),
    createdAt: instantSchema,
  })
  .meta({ id: 'InboxReportResponseDto' });

/** Where a page of reports is in the walk. */
export const inboxReportPageMetaSchema = z
  .object({
    limit: z.number().meta({ description: 'Reports per page, as asked for.', example: 100 }),
    nextCursor: z.string().nullable().meta({
      description:
        'Send it back as `cursor`, with the same `status`, for the page after this one. Null on the last page.',
    }),
  })
  .meta({ id: 'InboxReportPageMetaDto' });

export const inboxReportPageResponseSchema = pageSchema(
  inboxReportResponseSchema,
  inboxReportPageMetaSchema,
).meta({ id: 'InboxReportPageResponseDto' });
