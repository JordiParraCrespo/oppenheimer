import {
  analyticsBreakdownMetaSchema,
  analyticsBreakdownResponseSchema,
  analyticsBreakdownRowSchema,
} from '@oppenheimer/api-contracts/analytics';
import { createZodDto } from 'nestjs-zod';

/** One row of a breakdown: a session's, a task's or a project's figures. */
export class AnalyticsBreakdownRowDto extends createZodDto(analyticsBreakdownRowSchema) {}

/** Where the page is in the breakdown. */
export class AnalyticsBreakdownMetaDto extends createZodDto(analyticsBreakdownMetaSchema) {}

export class AnalyticsBreakdownResponseDto extends createZodDto(analyticsBreakdownResponseSchema) {}
