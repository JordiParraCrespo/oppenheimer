import { workAnalyticsQuerySchema } from '@oppenheimer/shared';
import { createZodDto } from 'nestjs-zod';

export class FindWorkAnalyticsRequest extends createZodDto(workAnalyticsQuerySchema) {}
