import { TELEGRAM_ACCOUNT_STATUSES } from '@oppenheimer/shared';
import { instantSchema, uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';

/** One of the caller's connected Telegram bots, as Settings lists it. Never its token: the host keeps it. */
export const telegramAccountResponseSchema = z
  .object({
    id: uuidSchema,
    hostId: uuidSchema.meta({ description: 'The host whose runner holds the token and polls.' }),
    label: z
      .string()
      .meta({ description: 'What the person and their bots call it.', example: 'Shop' }),
    status: z.enum(TELEGRAM_ACCOUNT_STATUSES).meta({
      description:
        'The bot as its host last reported it: `connecting` while the host checks the token or reconnects, `connected` is polling, `revoked` and `unlinked` offer Connect again with a token.',
    }),
    hostOnline: z.boolean().meta({
      description: 'Whether the host’s runner is connected now; nothing moves while it is not.',
    }),
    botId: z.string().nullable().meta({
      description: 'The Telegram bot’s own user id, once its token was checked.',
      example: '7012345678',
    }),
    username: z.string().nullable().meta({
      description:
        'The Telegram bot’s `@username`, without the `@`. Null until its host has reported it.',
      example: 'shop_helper_bot',
    }),
    displayName: z.string().nullable().meta({
      description:
        'The Telegram bot’s name, as @BotFather has it. Null until its host has reported it.',
    }),
    statusReason: z.string().nullable().meta({
      description:
        'Why the bot is revoked or unlinked, or why a bot that stays connected did not take its new token. Null while it connects, while nothing is wrong, and when the host gave no reason.',
    }),
    answeringBotId: uuidSchema.nullable().meta({
      description: 'The Oppenheimer bot that answers the owner here; null while none does.',
    }),
    ownerLinked: z.boolean().meta({
      description:
        'Whether the owner’s Telegram account is recorded, by the one-time `start` link.',
    }),
    linkedAt: instantSchema.meta({ description: 'When it was first connected.' }),
  })
  .meta({ id: 'TelegramAccountResponseDto' });
