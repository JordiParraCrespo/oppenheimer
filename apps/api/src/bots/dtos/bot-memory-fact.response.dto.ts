import {
  botMemoryFactPageResponseSchema,
  botMemoryFactResponseSchema,
} from '@oppenheimer/api-contracts/bots';
import { createZodDto } from 'nestjs-zod';

export class BotMemoryFactResponseDto extends createZodDto(botMemoryFactResponseSchema) {}

/** One page of what a bot remembers, in the order asked for. */
export class BotMemoryFactPageResponseDto extends createZodDto(botMemoryFactPageResponseSchema) {}
