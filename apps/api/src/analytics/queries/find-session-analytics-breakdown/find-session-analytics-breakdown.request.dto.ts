import { sessionAnalyticsBreakdownQuerySchema } from '@oppenheimer/shared';
import { createZodDto } from 'nestjs-zod';

export class FindSessionAnalyticsBreakdownRequest extends createZodDto(
  sessionAnalyticsBreakdownQuerySchema,
) {}
