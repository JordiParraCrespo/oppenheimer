import { analyticsQuerySchema } from '@oppenheimer/shared';
import { createZodDto } from 'nestjs-zod';

export class FindAnalyticsRequest extends createZodDto(analyticsQuerySchema) {}
