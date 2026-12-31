import { WHATSAPP_CHAT_KINDS } from '@oppenheimer/shared';
import { instantSchema, uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';

/** A chat a linked number allows besides its owner's, and the bot that answers there. */
export const whatsappChatGrantResponseSchema = z
  .object({
    id: uuidSchema,
    accountId: uuidSchema.meta({ description: 'The linked number the chat is on.' }),
    chatId: z.string().meta({
      description: 'The chat’s WhatsApp id: a group’s, or a person’s number.',
      example: '120363000000000000@g.us',
    }),
    chatKind: z.enum(WHATSAPP_CHAT_KINDS),
    chatName: z.string().nullable().meta({
      description:
        'The group’s or person’s name as the number last saw it. Null when it has seen none.',
    }),
    botId: uuidSchema.nullable().meta({
      description: 'The bot that answers in this chat; null for the number’s default bot.',
    }),
    grantedByBotId: uuidSchema.nullable().meta({
      description:
        'The bot whose tool allowed the chat, in the owner’s own chat with it; null when allowed in Settings.',
    }),
    grantedAt: instantSchema,
  })
  .meta({ id: 'WhatsappChatGrantResponseDto' });
