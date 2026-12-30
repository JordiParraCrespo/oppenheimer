import { INBOX_MARKS } from '@oppenheimer/shared';
import { instantSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';
import { listPageMetaSchema, pageSchema } from '../common/index.js';

/** What the person did to one occurrence of an Inbox item. */
export const inboxMarkResponseSchema = z
  .object({
    itemKey: z.string().meta({
      description:
        'The occurrence: `session:<id>:<observedSince>`, `approval:<id>`, `pull:<repoId>#<number>@<sha>`, `run:<id>` or `notice:<sessionId>:<noticeId>`.',
    }),
    mark: z.enum(INBOX_MARKS),
    until: instantSchema
      .nullable()
      .meta({ description: 'When a snooze ends; null for every other mark.' }),
    updatedAt: instantSchema.meta({ description: 'When the mark was last set.' }),
  })
  .meta({ id: 'InboxMarkResponseDto' });

/** One page of a person’s marks, the newest changed first. */
export const inboxMarkPageResponseSchema = pageSchema(
  inboxMarkResponseSchema,
  listPageMetaSchema,
).meta({ id: 'InboxMarkPageResponseDto' });
