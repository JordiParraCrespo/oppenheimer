import {
  botPlanWindowSchema,
  botTurnPlanLimitsSchema,
  botTurnResponseSchema,
} from '@oppenheimer/api-contracts/bots-chat';
import { createZodDto } from 'nestjs-zod';

/** One of a subscription's usage windows. */
export class BotPlanWindowDto extends createZodDto(botPlanWindowSchema) {}

/** A subscription's usage windows as the turn's last answer said them. */
export class BotTurnPlanLimitsDto extends createZodDto(botTurnPlanLimitsSchema) {}

/** One turn: one message of yours and what the bot did with it. */
export class BotTurnResponseDto extends createZodDto(botTurnResponseSchema) {}
