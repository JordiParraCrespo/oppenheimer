import { botFaceSchema, botResponseSchema } from '@oppenheimer/api-contracts/bots';
import { createZodDto } from 'nestjs-zod';

/** The drawn face a bot had before it was a character: its hat, eyes and mouth. */
export class BotFaceDto extends createZodDto(botFaceSchema) {}

export class BotResponseDto extends createZodDto(botResponseSchema) {}
