import { toolAnalyticsBreakdownResponseSchema } from '@oppenheimer/api-contracts/analytics';
import { createZodDto } from 'nestjs-zod';

export class ToolAnalyticsBreakdownResponseDto extends createZodDto(
  toolAnalyticsBreakdownResponseSchema,
) {}
