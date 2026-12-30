import { PERSON_FACTS_PAGE_DEFAULT } from '@oppenheimer/shared';
import { instantSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';
import { pageSchema } from '../common/index.js';
import { botMemoryFactResponseSchema } from './bot-memory-fact.response.schema.js';

export const personAboutResponseSchema = z
  .object({
    about: z.string().meta({
      description: 'What the person wrote about themselves; empty when nothing was written.',
      example: 'I am Jordi. I work from Barcelona and like short answers.',
    }),
    updatedAt: instantSchema
      .nullable()
      .meta({ description: 'When it was last saved; null when it never was.' }),
  })
  .meta({ id: 'PersonAboutResponseDto' });

export const personFactPageMetaSchema = z
  .object({
    limit: z
      .number()
      .meta({ description: 'Facts per page, as asked for.', example: PERSON_FACTS_PAGE_DEFAULT }),
    nextCursor: z.string().nullable().meta({
      description:
        'Send it back as `cursor` for the older facts after this page. Null on the last page.',
    }),
    total: z.number().int().meta({
      description: 'How many facts about you your bots keep in all, on every page alike.',
      example: 12,
    }),
  })
  .meta({ id: 'PersonFactPageMetaDto' });

/** One page of the facts about the person that any of their bots keeps, newest first. */
export const personFactPageResponseSchema = pageSchema(
  botMemoryFactResponseSchema,
  personFactPageMetaSchema,
).meta({ id: 'PersonFactPageResponseDto' });
