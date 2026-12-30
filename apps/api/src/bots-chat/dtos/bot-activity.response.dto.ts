import { botActivityResponseSchema } from '@oppenheimer/api-contracts/bots-chat';
import { createZodDto } from 'nestjs-zod';

export class BotActivityResponseDto extends createZodDto(botActivityResponseSchema) {}
