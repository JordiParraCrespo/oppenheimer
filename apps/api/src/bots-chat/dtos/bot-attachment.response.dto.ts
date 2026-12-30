import { botAttachmentResponseSchema } from '@oppenheimer/api-contracts/bots-chat';
import { createZodDto } from 'nestjs-zod';

/** An image in a bot's chat: picked in the composer, or carried by a message of yours. */
export class BotAttachmentResponseDto extends createZodDto(botAttachmentResponseSchema) {}
