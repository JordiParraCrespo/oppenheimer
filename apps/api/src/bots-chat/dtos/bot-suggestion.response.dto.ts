import { botSuggestionResponseSchema } from '@oppenheimer/api-contracts/bots-chat';
import { createZodDto } from 'nestjs-zod';

/** `GET /bots/:id/suggestion`. */
export class BotSuggestionResponseDto extends createZodDto(botSuggestionResponseSchema) {}
