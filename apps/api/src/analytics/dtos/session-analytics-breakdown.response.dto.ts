import {
  sessionAnalyticsBreakdownResponseSchema,
  sessionAnalyticsBreakdownRowSchema,
} from '@oppenheimer/api-contracts/analytics';
import { createZodDto } from 'nestjs-zod';

/** One row of the Sessions tab's table: a session's, a task's or a project's figures. */
export class SessionAnalyticsBreakdownRowDto extends createZodDto(
  sessionAnalyticsBreakdownRowSchema,
) {}

export class SessionAnalyticsBreakdownResponseDto extends createZodDto(
  sessionAnalyticsBreakdownResponseSchema,
) {}
