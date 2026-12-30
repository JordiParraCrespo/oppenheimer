import {
  botGoalPausedResponseSchema,
  botGoalResponseSchema,
  botGoalStateResponseSchema,
  botGoalWaitingResponseSchema,
} from '@oppenheimer/api-contracts/bots-chat';
import { createZodDto } from 'nestjs-zod';

/** A system's rate limit the goal's next turn waits out. */
export class BotGoalWaitingResponseDto extends createZodDto(botGoalWaitingResponseSchema) {}

export class BotGoalPausedResponseDto extends createZodDto(botGoalPausedResponseSchema) {}

/** The goal a bot set itself, open now. */
export class BotGoalResponseDto extends createZodDto(botGoalResponseSchema) {}

/** `GET /bots/:id/goal`: the bot's goal, or none. */
export class BotGoalStateResponseDto extends createZodDto(botGoalStateResponseSchema) {}
