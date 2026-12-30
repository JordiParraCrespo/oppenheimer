import {
  botAnalyticsAutomationSchema,
  botAnalyticsEndingSchema,
  botAnalyticsResponseSchema,
  botAnalyticsRowSchema,
  botAnalyticsRunsByDaySchema,
  botAnalyticsSkipSchema,
  botAnalyticsTotalsSchema,
  botAnalyticsWaitingSchema,
  botAnalyticsWokeSchema,
} from '@oppenheimer/api-contracts/analytics';
import { createZodDto } from 'nestjs-zod';

/** The range's headline figures. */
export class BotAnalyticsTotalsDto extends createZodDto(botAnalyticsTotalsSchema) {}

export class BotAnalyticsWokeDto extends createZodDto(botAnalyticsWokeSchema) {}

export class BotAnalyticsEndingDto extends createZodDto(botAnalyticsEndingSchema) {}

export class BotAnalyticsWaitingDto extends createZodDto(botAnalyticsWaitingSchema) {}

export class BotAnalyticsRunsByDayDto extends createZodDto(botAnalyticsRunsByDaySchema) {}

export class BotAnalyticsSkipDto extends createZodDto(botAnalyticsSkipSchema) {}

export class BotAnalyticsAutomationDto extends createZodDto(botAnalyticsAutomationSchema) {}

export class BotAnalyticsRowDto extends createZodDto(botAnalyticsRowSchema) {}

export class BotAnalyticsResponseDto extends createZodDto(botAnalyticsResponseSchema) {}
