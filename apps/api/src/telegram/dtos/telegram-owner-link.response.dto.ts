import { telegramOwnerLinkResponseSchema } from '@oppenheimer/api-contracts/telegram';
import { createZodDto } from 'nestjs-zod';

/** A one-time `start` link that records whoever opens it in Telegram as the bot's owner. */
export class TelegramOwnerLinkResponseDto extends createZodDto(telegramOwnerLinkResponseSchema) {}
