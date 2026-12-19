import { analyticsToolsBreakdownQuerySchema } from '@oppenheimer/shared';
import { createZodDto } from 'nestjs-zod';

export class FindToolAnalyticsBreakdownRequest extends createZodDto(
  analyticsToolsBreakdownQuerySchema,
) {}
