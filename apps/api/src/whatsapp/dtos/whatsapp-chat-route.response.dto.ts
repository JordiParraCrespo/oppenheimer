import { ApiProperty } from '@nestjs/swagger';
import { PaginatedResponseDto } from '@oppenheimer/backend-core';
import {
  WHATSAPP_CHAT_HEALTHS,
  WHATSAPP_CHAT_KINDS,
  type WhatsappChatHealth,
  type WhatsappChatKind,
} from '@oppenheimer/shared';
import { WhatsappChatGrantResponseDto } from './whatsapp-chat-grant.response.dto';

/** One chat a linked number has seen, or allows, and who answers it there. */
export class WhatsappChatRouteResponseDto {
  @ApiProperty({
    example: '120363000000000000@g.us',
    description: 'The chat’s WhatsApp id: a group’s, or a person’s number.',
  })
  chatId!: string;

  @ApiProperty({ enum: WHATSAPP_CHAT_KINDS })
  chatKind!: WhatsappChatKind;

  @ApiProperty({
    type: String,
    nullable: true,
    description: 'The group’s or person’s name as the number last saw it.',
  })
  chatName!: string | null;

  @ApiProperty({ description: 'How many of its messages the number keeps.' })
  messageCount!: number;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description: 'When the number last saw a message in it; null for a chat allowed before any.',
  })
  lastAt!: string | null;

  @ApiProperty({
    type: WhatsappChatGrantResponseDto,
    nullable: true,
    description:
      'Its grant: the chat is answered, by `botId` (null: the number’s default bot). Null when no one answers it.',
  })
  grant!: WhatsappChatGrantResponseDto | null;

  @ApiProperty({
    enum: WHATSAPP_CHAT_HEALTHS,
    description:
      'How an allowed chat stands: `stopped` while the person’s request to stop holds, `unanswered` when the number’s last three messages there went unanswered, else `ok`.',
  })
  health!: WhatsappChatHealth;

  @ApiProperty({
    description:
      'The owner’s own chat with the number, listed first among people: always answered by the number’s default bot, never routed (`grant` is null).',
  })
  isOwner!: boolean;
}

/** How many chats one bot answers by name among those counted. */
export class WhatsappChatBotCountDto {
  @ApiProperty({ format: 'uuid' })
  botId!: string;

  @ApiProperty({ example: 12 })
  count!: number;
}

/** What each choice of who answers would leave, with the words and the tab applied. */
export class WhatsappChatByCountsDto {
  @ApiProperty({ example: 140 })
  all!: number;

  @ApiProperty({
    description: 'Answered by a bot of their own, or by the default while the number has one.',
    example: 40,
  })
  answered!: number;

  @ApiProperty({ example: 100 })
  none!: number;

  @ApiProperty({ description: 'Answered by the number’s default bot.', example: 28 })
  default!: number;

  @ApiProperty({
    type: [WhatsappChatBotCountDto],
    description: 'Each bot that answers at least one by name; a bot not listed answers none.',
  })
  bots!: WhatsappChatBotCountDto[];
}

/** What picking each tab would leave, with the words applied. */
export class WhatsappChatTabCountsDto {
  @ApiProperty({ example: 25 })
  group!: number;

  @ApiProperty({ example: 215 })
  person!: number;
}

/** The counts the list's tabs, filter and summary draw. */
export class WhatsappChatFacetsDto {
  @ApiProperty({ type: WhatsappChatTabCountsDto })
  tabCounts!: WhatsappChatTabCountsDto;

  @ApiProperty({ type: WhatsappChatByCountsDto })
  byCounts!: WhatsappChatByCountsDto;

  @ApiProperty({ description: 'Every chat of the number, nothing narrowed.', example: 240 })
  count!: number;

  @ApiProperty({ description: 'Of `count`, those answered at all.', example: 41 })
  answeredCount!: number;
}

/** Where the page is in the narrowed chats, and what each narrowing would leave. */
export class WhatsappChatRoutesMetaDto {
  @ApiProperty({ description: 'The narrowed chats in all, across every page.', example: 140 })
  total!: number;

  @ApiProperty({
    description: '1-based page answered; the last one when the one asked for is past the end.',
    example: 1,
  })
  page!: number;

  @ApiProperty({ description: 'Chats per page.', example: 25 })
  limit!: number;

  @ApiProperty({ example: 6 })
  totalPages!: number;

  @ApiProperty({ type: WhatsappChatFacetsDto })
  facets!: WhatsappChatFacetsDto;
}

/** `GET /whatsapp/accounts/:id/chats`: one page of a number's chats, with the counts the list draws. */
export class WhatsappChatRoutesResponseDto extends PaginatedResponseDto(
  WhatsappChatRouteResponseDto,
  WhatsappChatRoutesMetaDto,
) {}
