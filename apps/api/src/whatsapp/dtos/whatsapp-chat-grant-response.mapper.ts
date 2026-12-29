import { Injectable } from '@nestjs/common';
import { toPageMeta } from '@oppenheimer/backend-core';
import type { ResponseMapper } from '@oppenheimer/backend-ddd';
import type { WhatsappChatGrantEntity } from '../domain/whatsapp-chat-grant.entity';
import type {
  WhatsappChatRoutePage,
  WhatsappChatRouteRow,
} from '../domain/whatsapp-chat-route.policy';
import { WhatsappChatGrantResponseDto } from './whatsapp-chat-grant.response.dto';
import {
  WhatsappChatRouteResponseDto,
  type WhatsappChatRoutesResponseDto,
} from './whatsapp-chat-route.response.dto';

@Injectable()
export class WhatsappChatGrantResponseMapper
  implements ResponseMapper<WhatsappChatGrantEntity, WhatsappChatGrantResponseDto>
{
  toResponse(entity: WhatsappChatGrantEntity): WhatsappChatGrantResponseDto {
    const response = new WhatsappChatGrantResponseDto();
    response.id = entity.id;
    response.accountId = entity.accountId;
    response.chatId = entity.chatId;
    response.chatKind = entity.chatKind;
    response.chatName = entity.chatName;
    response.botId = entity.botId;
    response.grantedByBotId = entity.grantedByBotId;
    response.grantedAt = entity.createdAt.toISOString();
    return response;
  }

  /** A chat of a number as Settings lists it, with its grant when it is answered. */
  toRouteResponse(row: WhatsappChatRouteRow): WhatsappChatRouteResponseDto {
    const response = new WhatsappChatRouteResponseDto();
    response.chatId = row.chatId;
    response.chatKind = row.chatKind;
    response.chatName = row.chatName;
    response.messageCount = row.messageCount;
    response.lastAt = row.lastAt?.toISOString() ?? null;
    response.grant = row.grant ? this.toResponse(row.grant) : null;
    response.health = row.health;
    response.isOwner = row.isOwner;
    return response;
  }

  /** A page of a number's chats, where it sits in the narrowed list, and the counts the list draws. */
  toRoutePageResponse(page: WhatsappChatRoutePage): WhatsappChatRoutesResponseDto {
    return {
      data: page.rows.map((row) => this.toRouteResponse(row)),
      meta: {
        ...toPageMeta({ count: page.total, page: page.page, limit: page.limit }),
        facets: {
          tabCounts: { ...page.facets.tabCounts },
          byCounts: {
            ...page.facets.byCounts,
            bots: page.facets.byCounts.bots.map((bot) => ({ ...bot })),
          },
          count: page.facets.count,
          answeredCount: page.facets.answeredCount,
        },
      },
    };
  }
}
