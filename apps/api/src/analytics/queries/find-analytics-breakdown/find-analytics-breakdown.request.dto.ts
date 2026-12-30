import { analyticsBreakdownQuerySchema } from '@oppenheimer/shared';
import { createZodDto } from 'nestjs-zod';

export class FindAnalyticsBreakdownRequest extends createZodDto(analyticsBreakdownQuerySchema) {}
