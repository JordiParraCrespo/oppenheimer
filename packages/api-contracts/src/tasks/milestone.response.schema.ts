import { calendarDateSchema, instantSchema, uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';
import { pageSchema } from '../common/index.js';

export const milestoneResponseSchema = z
  .object({
    id: uuidSchema,
    projectId: uuidSchema,
    name: z.string().meta({ example: 'Ship XRP Mobile 2.0 to TestFlight' }),
    startDate: calendarDateSchema.nullable().optional().meta({
      description:
        'The day it starts; on or before `targetDate` when both are set. Null when none is set.',
      example: '2026-10-01',
    }),
    targetDate: calendarDateSchema
      .nullable()
      .optional()
      .meta({ description: 'The day it ends. Null when none is set.', example: '2026-11-01' }),
    doneCount: z.number().meta({ description: 'Its tasks that are Done.' }),
    totalCount: z.number().meta({ description: 'All its tasks.' }),
    version: z.number().meta({
      description:
        'Goes up on every write. Send it back as `expectedVersion` to write only if nobody else has.',
      example: 3,
    }),
    createdAt: instantSchema,
  })
  .meta({ id: 'MilestoneResponseDto' });

export const milestonePageMetaSchema = z
  .object({
    total: z.number().int().meta({ description: 'How many milestones match the filters in all.' }),
    limit: z
      .number()
      .int()
      .meta({ description: 'Milestones per page, as asked for.', example: 50 }),
    nextCursor: z.string().nullable().meta({
      description:
        'Send it back as `cursor`, with the same filters, for the page after this one. Null on the last page.',
    }),
  })
  .meta({ id: 'MilestonePageMetaDto' });

/** One page of the milestones, oldest first. */
export const milestonePageResponseSchema = pageSchema(
  milestoneResponseSchema,
  milestonePageMetaSchema,
).meta({ id: 'MilestonePageResponseDto' });
