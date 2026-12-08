import { sessionAnalyticsQuerySchema } from '@oppenheimer/shared';
import { createZodDto } from 'nestjs-zod';

export class FindSessionAnalyticsRequest extends createZodDto(sessionAnalyticsQuerySchema) {}
