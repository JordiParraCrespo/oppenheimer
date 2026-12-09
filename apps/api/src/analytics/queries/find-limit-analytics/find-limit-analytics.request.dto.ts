import { analyticsLimitsQuerySchema } from '@oppenheimer/shared';
import { createZodDto } from 'nestjs-zod';

export class FindLimitAnalyticsRequest extends createZodDto(analyticsLimitsQuerySchema) {}
