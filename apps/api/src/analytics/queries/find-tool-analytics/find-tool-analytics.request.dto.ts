import { analyticsToolsQuerySchema } from '@oppenheimer/shared';
import { createZodDto } from 'nestjs-zod';

export class FindToolAnalyticsRequest extends createZodDto(analyticsToolsQuerySchema) {}
