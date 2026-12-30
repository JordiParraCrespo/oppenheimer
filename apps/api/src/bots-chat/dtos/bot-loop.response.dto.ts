import {
  botLoopResponseSchema,
  botLoopStateResponseSchema,
} from '@oppenheimer/api-contracts/bots-chat';
import { createZodDto } from 'nestjs-zod';

/** The loop a bot runs, open now (`/loop`). */
export class BotLoopResponseDto extends createZodDto(botLoopResponseSchema) {}

/** `GET /bots/:id/loop`: the bot's loop, or none. */
export class BotLoopStateResponseDto extends createZodDto(botLoopStateResponseSchema) {}
