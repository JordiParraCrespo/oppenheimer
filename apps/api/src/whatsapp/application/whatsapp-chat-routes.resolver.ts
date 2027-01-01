import { Inject, Injectable } from '@nestjs/common';
import type { AccessScope } from '@oppenheimer/backend-authz';
import {
  CHANNEL_UNANSWERED_AFTER,
  type FindWhatsappChatRoutesDto,
  type WhatsappChatTab,
} from '@oppenheimer/shared';
import type {
  WhatsappChatListing,
  WhatsappChatRouteRecord,
  WhatsappChatRouteRepositoryPort,
} from '../database/whatsapp-chat-route.repository.port';
import type { WhatsappMessageRepositoryPort } from '../database/whatsapp-message.repository.port';
import type { WhatsappAccountEntity } from '../domain/whatsapp-account.entity';
import {
  unroutableWhatsappNumbers,
  type WhatsappChatRoutePage,
  type WhatsappChatRouteRow,
  whatsappChatHealth,
  whatsappChatSearchWords,
} from '../domain/whatsapp-chat-route.policy';
import { WHATSAPP_CHAT_ROUTE_REPOSITORY, WHATSAPP_MESSAGE_REPOSITORY } from '../whatsapp.di-tokens';
import { WhatsappChatResolver } from './whatsapp-chat.resolver';

const KIND_OF_TAB = { group: 'group', person: 'direct' } as const satisfies Record<
  WhatsappChatTab,
  string
>;

/**
 * One of the caller's numbers and its chats as Settings lists them: the ones
 * it saw, the groups and contacts its device reports, every one it allows and
 * the owner's own, each with its grant and how it stands. A page of them for
 * the list, or the ones a change of who answers names, by id; never the
 * whole list.
 */
@Injectable()
export class WhatsappChatRoutesResolver {
  constructor(
    private readonly chats: WhatsappChatResolver,
    @Inject(WHATSAPP_CHAT_ROUTE_REPOSITORY)
    private readonly routes: WhatsappChatRouteRepositoryPort,
    @Inject(WHATSAPP_MESSAGE_REPOSITORY)
    private readonly messages: WhatsappMessageRepositoryPort,
  ) {}

  /** One page of the number's chats, narrowed as asked, with what each narrowing leaves. */
  async page(
    scope: AccessScope,
    accountId: string,
    filter: FindWhatsappChatRoutesDto,
  ): Promise<WhatsappChatRoutePage> {
    const account = await this.chats.account(scope, accountId);
    const listing = this.listingOf(account);
    const found = await this.routes.findPage(listing, {
      kind: filter.tab === undefined ? null : KIND_OF_TAB[filter.tab],
      by: filter.by,
      words: whatsappChatSearchWords(filter.q),
      except: filter.except ?? null,
      page: filter.page,
      limit: filter.limit,
    });
    return {
      rows: await this.withHealth(listing, found.rows),
      total: found.total,
      page: found.page,
      limit: filter.limit,
      facets: found.facets,
    };
  }

  /** The number and those of `chatIds` its list holds (never the owner's own), by id. */
  async byIds(
    scope: AccessScope,
    accountId: string,
    chatIds: readonly string[],
  ): Promise<{ account: WhatsappAccountEntity; rows: WhatsappChatRouteRow[] }> {
    const account = await this.chats.account(scope, accountId);
    const listing = this.listingOf(account);
    const found = await this.routes.findByIds(listing, chatIds);
    return { account, rows: await this.withHealth(listing, found) };
  }

  private listingOf(account: WhatsappAccountEntity): WhatsappChatListing {
    return {
      organizationId: account.organizationId,
      accountId: account.id,
      unroutable: unroutableWhatsappNumbers(account),
      ownerChatId: account.ownerPhone,
      hasDefault: account.answeringBotId !== null,
    };
  }

  /** How each allowed chat of the page stands: only these are asked about. */
  private async withHealth(
    listing: WhatsappChatListing,
    rows: readonly WhatsappChatRouteRecord[],
  ): Promise<WhatsappChatRouteRow[]> {
    const allowed = rows.flatMap((row) => (row.grant ? [row.chatId] : []));
    const unanswered = await this.messages.findUnanswered(
      listing,
      allowed,
      CHANNEL_UNANSWERED_AFTER,
    );
    return rows.map((row) => ({ ...row, health: whatsappChatHealth(row.grant, unanswered) }));
  }
}
