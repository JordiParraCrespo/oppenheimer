import { findWhatsappChatRoutesSchema } from '@oppenheimer/shared';
import { createZodDto } from 'nestjs-zod';

export class FindWhatsappChatRoutesRequest extends createZodDto(findWhatsappChatRoutesSchema) {}
