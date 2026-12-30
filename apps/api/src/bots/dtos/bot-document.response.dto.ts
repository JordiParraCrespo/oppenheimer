import { botDocumentResponseSchema } from '@oppenheimer/api-contracts/bots';
import { createZodDto } from 'nestjs-zod';

export class BotDocumentResponseDto extends createZodDto(botDocumentResponseSchema) {}
