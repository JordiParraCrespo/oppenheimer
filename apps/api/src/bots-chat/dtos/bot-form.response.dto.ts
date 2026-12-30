import {
  botFormFieldResponseSchema,
  botFormResponseSchema,
  botPendingFormResponseSchema,
} from '@oppenheimer/api-contracts/bots-chat';
import { createZodDto } from 'nestjs-zod';

/** One field of a form. `min`, `max` and `options` are null on the kinds that have none. */
export class BotFormFieldResponseDto extends createZodDto(botFormFieldResponseSchema) {}

/** A form a bot asked its owner to fill (`ask_form`). */
export class BotFormResponseDto extends createZodDto(botFormResponseSchema) {}

/** `GET /bots/:id/form`: the form that waits, if one does. */
export class BotPendingFormResponseDto extends createZodDto(botPendingFormResponseSchema) {}
