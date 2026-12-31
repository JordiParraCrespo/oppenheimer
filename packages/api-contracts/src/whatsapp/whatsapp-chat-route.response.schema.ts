import { WHATSAPP_CHAT_HEALTHS, WHATSAPP_CHAT_KINDS } from '@oppenheimer/shared';
import { instantSchema, uuidSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';
import { pageSchema } from '../common/index.js';
import { whatsappChatGrantResponseSchema } from './whatsapp-chat-grant.response.schema.js';

/** One chat a linked number has seen, or allows, and who answers it there. */
export const whatsappChatRouteResponseSchema = z
  .object({
    chatId: z.string().meta({
      description: 'The chat’s WhatsApp id: a group’s, or a person’s number.',
      example: '120363000000000000@g.us',
    }),
    chatKind: z.enum(WHATSAPP_CHAT_KINDS),
    chatName: z.string().nullable().meta({
      description:
        'The group’s or person’s name as the number last saw it. Null when it has seen none.',
    }),
    messageCount: z.number().meta({ description: 'How many of its messages the number keeps.' }),
    lastAt: instantSchema.nullable().meta({
      description: 'When the number last saw a message in it; null for a chat allowed before any.',
    }),
    grant: whatsappChatGrantResponseSchema.nullable().meta({
      description:
        'Its grant: the chat is answered, by `botId` (null: the number’s default bot). Null when no one answers it.',
    }),
    health: z.enum(WHATSAPP_CHAT_HEALTHS).meta({
      description:
        'How an allowed chat stands: `stopped` while the person’s request to stop holds, `unanswered` when the number’s last three messages there went unanswered, else `ok`.',
    }),
    isOwner: z.boolean().meta({
      description:
        'The owner’s own chat with the number, listed first among people: always answered by the number’s default bot, never routed (`grant` is null).',
    }),
  })
  .meta({ id: 'WhatsappChatRouteResponseDto' });

/** How many chats one bot answers by name among those counted. */
export const whatsappChatBotCountSchema = z
  .object({
    botId: uuidSchema,
    count: z.number().meta({ example: 12 }),
  })
  .meta({ id: 'WhatsappChatBotCountDto' });

/** What each choice of who answers would leave, with the words and the tab applied. */
export const whatsappChatByCountsSchema = z
  .object({
    all: z.number().meta({ example: 140 }),
    answered: z.number().meta({
      description: 'Answered by a bot of their own, or by the default while the number has one.',
      example: 40,
    }),
    none: z.number().meta({ example: 100 }),
    default: z.number().meta({ description: 'Answered by the number’s default bot.', example: 28 }),
    bots: z.array(whatsappChatBotCountSchema).meta({
      description: 'Each bot that answers at least one by name; a bot not listed answers none.',
    }),
  })
  .meta({ id: 'WhatsappChatByCountsDto' });

/** What picking each tab would leave, with the words applied. */
export const whatsappChatTabCountsSchema = z
  .object({
    group: z.number().meta({ example: 25 }),
    person: z.number().meta({ example: 215 }),
  })
  .meta({ id: 'WhatsappChatTabCountsDto' });

/** The counts the list's tabs, filter and summary draw. */
export const whatsappChatFacetsSchema = z
  .object({
    tabCounts: whatsappChatTabCountsSchema,
    byCounts: whatsappChatByCountsSchema,
    count: z
      .number()
      .meta({ description: 'Every chat of the number, nothing narrowed.', example: 240 }),
    answeredCount: z
      .number()
      .meta({ description: 'Of `count`, those answered at all.', example: 41 }),
  })
  .meta({ id: 'WhatsappChatFacetsDto' });

/** Where the page is in the narrowed chats, and what each narrowing would leave. */
export const whatsappChatRoutesMetaSchema = z
  .object({
    total: z
      .number()
      .meta({ description: 'The narrowed chats in all, across every page.', example: 140 }),
    page: z.number().meta({
      description: '1-based page answered; the last one when the one asked for is past the end.',
      example: 1,
    }),
    limit: z.number().meta({ description: 'Chats per page.', example: 25 }),
    totalPages: z.number().meta({ example: 6 }),
    facets: whatsappChatFacetsSchema,
  })
  .meta({ id: 'WhatsappChatRoutesMetaDto' });

/** `GET /whatsapp/accounts/:id/chats`: one page of a number's chats, with the counts the list draws. */
export const whatsappChatRoutesResponseSchema = pageSchema(
  whatsappChatRouteResponseSchema,
  whatsappChatRoutesMetaSchema,
).meta({ id: 'WhatsappChatRoutesResponseDto' });
