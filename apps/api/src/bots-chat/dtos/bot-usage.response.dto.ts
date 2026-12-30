import {
  botTokenCountsResponseSchema,
  botUsageBackgroundResponseSchema,
  botUsageModelResponseSchema,
  botUsageResponseSchema,
} from '@oppenheimer/api-contracts/bots-chat';
import { createZodDto } from 'nestjs-zod';

/** Tokens spent, cache reads and writes as part of the input. */
export class BotTokenCountsResponseDto extends createZodDto(botTokenCountsResponseSchema) {}

export class BotUsageModelResponseDto extends createZodDto(botUsageModelResponseSchema) {}

export class BotUsageBackgroundResponseDto extends createZodDto(botUsageBackgroundResponseSchema) {}

/** `GET /bots/:id/usage`: what the bot's chat has spent (`/usage`). */
export class BotUsageResponseDto extends createZodDto(botUsageResponseSchema) {}
