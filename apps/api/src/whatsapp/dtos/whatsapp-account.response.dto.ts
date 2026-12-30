import { whatsappAccountResponseSchema } from '@oppenheimer/api-contracts/whatsapp';
import { createZodDto } from 'nestjs-zod';

/** One of the caller's linked WhatsApp numbers, as Settings lists it. Never its keys: the host keeps them. */
export class WhatsappAccountResponseDto extends createZodDto(whatsappAccountResponseSchema) {}
