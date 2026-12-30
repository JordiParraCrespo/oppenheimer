import { whatsappChatGrantResponseSchema } from '@oppenheimer/api-contracts/whatsapp';
import { createZodDto } from 'nestjs-zod';

/** A chat a linked number allows besides its owner's, and the bot that answers there. */
export class WhatsappChatGrantResponseDto extends createZodDto(whatsappChatGrantResponseSchema) {}
