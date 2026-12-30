import { instantSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';
import { pageSchema } from '../common/index.js';

const FLAG_CHANGE_ACTIONS = [
  'targeting_updated',
  'toggled',
  'segment_created',
  'segment_updated',
  'segment_deleted',
] as const;

export const flagChangeResponseSchema = z
  .object({
    id: z.string(),
    subjectType: z.enum(['flag', 'segment']),
    subjectKey: z.string(),
    action: z.enum(FLAG_CHANGE_ACTIONS),
    actorId: z.string().nullable(),
    comment: z.string().nullable().meta({ description: 'Why, in the author’s words.' }),
    before: z.record(z.string(), z.unknown()).nullable(),
    after: z.record(z.string(), z.unknown()).nullable(),
    createdAt: instantSchema,
  })
  .meta({ id: 'FlagChangeResponseDto' });

export const flagChangePaginationMetaSchema = z
  .object({
    total: z.number(),
    page: z.number(),
    limit: z.number(),
    totalPages: z.number(),
  })
  .meta({ id: 'FlagChangePaginationMetaDto' });

export const paginatedFlagChangesResponseSchema = pageSchema(
  flagChangeResponseSchema,
  flagChangePaginationMetaSchema,
).meta({ id: 'PaginatedFlagChangesResponseDto' });
