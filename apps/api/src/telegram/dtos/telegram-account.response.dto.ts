import { telegramAccountResponseSchema } from '@oppenheimer/api-contracts/telegram';
import { createZodDto } from 'nestjs-zod';

/** One of the caller's connected Telegram bots, as Settings lists it. Never its token: the host keeps it. */
export class TelegramAccountResponseDto extends createZodDto(telegramAccountResponseSchema) {}
