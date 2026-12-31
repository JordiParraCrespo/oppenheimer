import { calendarDateSchema, uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';

/** What every Analytics answer opens with: the range it read, where, and its days. */
export const analyticsRangeResponseSchema = z
  .object({
    from: calendarDateSchema,
    to: calendarDateSchema,
    timeZone: z.string(),
    projectId: uuidSchema
      .nullable()
      .optional()
      .meta({ description: 'The project the read was narrowed to; null for every project.' }),
    days: z
      .array(z.string())
      .meta({ description: 'Every day of the range, `YYYY-MM-DD`; every `…ByDay` follows it.' }),
  })
  .meta({ id: 'AnalyticsRangeResponseDto' });
