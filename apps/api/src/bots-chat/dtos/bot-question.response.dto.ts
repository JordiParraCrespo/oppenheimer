import {
  botPendingQuestionResponseSchema,
  botQuestionAnswerResponseSchema,
  botQuestionItemResponseSchema,
  botQuestionOptionResponseSchema,
  botQuestionResponseSchema,
} from '@oppenheimer/api-contracts/bots-chat';
import { createZodDto } from 'nestjs-zod';

/** One option of a question. */
export class BotQuestionOptionResponseDto extends createZodDto(botQuestionOptionResponseSchema) {}

/** One question of a card, the shape of Claude Code's `AskUserQuestion`. */
export class BotQuestionItemResponseDto extends createZodDto(botQuestionItemResponseSchema) {}

/** One question's answer: the options picked, by index, and the person's own words. */
export class BotQuestionAnswerResponseDto extends createZodDto(botQuestionAnswerResponseSchema) {}

/** A card of questions a bot put to its owner (`ask_user`). */
export class BotQuestionResponseDto extends createZodDto(botQuestionResponseSchema) {}

/** `GET /bots/:id/question`: the card that waits, if one does. */
export class BotPendingQuestionResponseDto extends createZodDto(botPendingQuestionResponseSchema) {}
