import { TELEGRAM_OWNER_LINK_TTL_MINUTES } from '@oppenheimer/shared';
import { absoluteUrlSchema, instantSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';

/** A one-time `start` link that records whoever opens it in Telegram as the bot's owner. */
export const telegramOwnerLinkResponseSchema = z
  .object({
    url: absoluteUrlSchema.meta({
      description: 'Opens the bot in Telegram and sends it `/start` with the one-time code.',
      example: 'https://t.me/shop_helper_bot?start=Q2xhdWRlIHdhcyBoZXJl',
    }),
    expiresAt: instantSchema.meta({
      description: `When the link stops working: ${TELEGRAM_OWNER_LINK_TTL_MINUTES} minutes after it was made.`,
    }),
  })
  .meta({ id: 'TelegramOwnerLinkResponseDto' });
