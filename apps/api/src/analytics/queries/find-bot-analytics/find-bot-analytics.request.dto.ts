import { botAnalyticsQuerySchema } from '@oppenheimer/shared';
import { createZodDto } from 'nestjs-zod';

export class FindBotAnalyticsRequest extends createZodDto(botAnalyticsQuerySchema) {}
