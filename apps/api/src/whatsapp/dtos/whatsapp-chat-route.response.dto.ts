import {
  whatsappChatBotCountSchema,
  whatsappChatByCountsSchema,
  whatsappChatFacetsSchema,
  whatsappChatRouteResponseSchema,
  whatsappChatRoutesMetaSchema,
  whatsappChatRoutesResponseSchema,
  whatsappChatTabCountsSchema,
} from '@oppenheimer/api-contracts/whatsapp';
import { createZodDto } from 'nestjs-zod';

/** One chat a linked number has seen, or allows, and who answers it there. */
export class WhatsappChatRouteResponseDto extends createZodDto(whatsappChatRouteResponseSchema) {}

/** How many chats one bot answers by name among those counted. */
export class WhatsappChatBotCountDto extends createZodDto(whatsappChatBotCountSchema) {}

/** What each choice of who answers would leave, with the words and the tab applied. */
export class WhatsappChatByCountsDto extends createZodDto(whatsappChatByCountsSchema) {}

/** What picking each tab would leave, with the words applied. */
export class WhatsappChatTabCountsDto extends createZodDto(whatsappChatTabCountsSchema) {}

/** The counts the list's tabs, filter and summary draw. */
export class WhatsappChatFacetsDto extends createZodDto(whatsappChatFacetsSchema) {}

/** Where the page is in the narrowed chats, and what each narrowing would leave. */
export class WhatsappChatRoutesMetaDto extends createZodDto(whatsappChatRoutesMetaSchema) {}

/** `GET /whatsapp/accounts/:id/chats`: one page of a number's chats, with the counts the list draws. */
export class WhatsappChatRoutesResponseDto extends createZodDto(whatsappChatRoutesResponseSchema) {}
