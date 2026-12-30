import { analyticsRangeResponseSchema } from '@oppenheimer/api-contracts/analytics';
import { createZodDto } from 'nestjs-zod';

/** What every Analytics answer opens with: the range it read, where, and its days. */
export class AnalyticsRangeResponseDto extends createZodDto(analyticsRangeResponseSchema) {}
