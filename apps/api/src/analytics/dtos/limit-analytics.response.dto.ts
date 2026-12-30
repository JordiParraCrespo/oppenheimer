import {
  limitAnalyticsResponseSchema,
  limitPaceSchema,
  limitSeriesSchema,
} from '@oppenheimer/api-contracts/analytics';
import { createZodDto } from 'nestjs-zod';

/** One account's window over the range. */
export class LimitSeriesDto extends createZodDto(limitSeriesSchema) {}

/** One account's weekly window as of its last reading. */
export class LimitPaceDto extends createZodDto(limitPaceSchema) {}

/** The plan's windows over a range. */
export class LimitAnalyticsResponseDto extends createZodDto(limitAnalyticsResponseSchema) {}
