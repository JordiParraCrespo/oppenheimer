import {
  botMemoryDreamResponseSchema,
  botMemoryDreamStateResponseSchema,
} from '@oppenheimer/api-contracts/bots-chat';
import { createZodDto } from 'nestjs-zod';

/** A bot's latest dream. */
export class BotMemoryDreamResponseDto extends createZodDto(botMemoryDreamResponseSchema) {}

/** `GET /bots/:id/memory/dream`. */
export class BotMemoryDreamStateResponseDto extends createZodDto(
  botMemoryDreamStateResponseSchema,
) {}
