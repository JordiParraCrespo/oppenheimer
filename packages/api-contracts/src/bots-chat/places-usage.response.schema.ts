import { PLACES_SKUS } from '@oppenheimer/shared';
import { instantSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';

export const placesSkuUsageResponseSchema = z
  .object({
    sku: z.enum(PLACES_SKUS).meta({
      description:
        'What Google bills the call as: a search (Text Search Pro), a place without hours (Place Details Pro), a place with hours (Place Details Enterprise).',
    }),
    used: z.number().meta({ description: 'Calls made this month.' }),
    free: z.number().meta({ description: 'Calls free a month: the most Oppenheimer makes.' }),
  })
  .meta({ id: 'PlacesSkuUsageResponseDto' });

export const placesUsageResponseSchema = z
  .object({
    month: z
      .string()
      .meta({ description: 'The billing month, on Pacific time.', example: '2026-11' }),
    resetsAt: instantSchema.meta({ description: "When the next month's free calls start." }),
    skus: z.array(placesSkuUsageResponseSchema),
  })
  .meta({ id: 'PlacesUsageResponseDto' });
