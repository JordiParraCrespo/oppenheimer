import { instantSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';
import { listPageMetaSchema, pageSchema } from '../common/index.js';
import { flagConditionSchema } from './feature-flag.response.schema.js';

export const flagSegmentResponseSchema = z
  .object({
    key: z.string(),
    name: z.string(),
    description: z.string().nullable(),
    conditions: z.array(flagConditionSchema).meta({ description: 'ANDed.' }),
    usedBy: z.array(z.string()).meta({ description: 'Flags whose rules target this segment.' }),
    updatedBy: z.string().nullable(),
    updatedAt: instantSchema,
  })
  .meta({ id: 'FlagSegmentResponseDto' });

/** One page of the flag segments, by key. */
export const flagSegmentPageResponseSchema = pageSchema(
  flagSegmentResponseSchema,
  listPageMetaSchema,
).meta({ id: 'FlagSegmentPageResponseDto' });
