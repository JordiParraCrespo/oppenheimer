import {
  heyApiSdk,
  type WhatsappAccountResponseDto,
  type WhatsappChatGrantResponseDto,
  type WhatsappChatRouteResponseDto,
} from '@oppenheimer/api-client';
import { callApi } from '@oppenheimer/frontend-core';
import { WHATSAPP_ROUTE_CHATS_MAX } from '@oppenheimer/shared/schemas/whatsapp';
import { injectable } from 'inversify';
import { WhatsappErrors } from './whatsapp.errors';
import { WhatsappAccountEntity } from './whatsapp-account.entity';
import { WhatsappChatGrantEntity } from './whatsapp-chat-grant.entity';
import { type WhatsappChatAnswer, WhatsappChatRouteEntity } from './whatsapp-chat-route.entity';

function toAccount(data: WhatsappAccountResponseDto): WhatsappAccountEntity {
  return new WhatsappAccountEntity(
    data.id,
    data.hostId,
    data.label,
    data.status,
    data.hostOnline,
    data.phone ?? null,
    data.displayName ?? null,
    data.qr ?? null,
    data.qrExpiresAt ? new Date(data.qrExpiresAt) : null,
    data.statusReason ?? null,
    data.linkedAt,
    data.answeringBotId ?? null,
    data.ownerNumber ?? null,
    data.ownerPendingNumber ?? null,
    data.ownerCodeExpiresAt ? new Date(data.ownerCodeExpiresAt) : null,
    data.ownerMovedAt ? new Date(data.ownerMovedAt) : null,
  );
}

function toGrant(data: WhatsappChatGrantResponseDto): WhatsappChatGrantEntity {
  return new WhatsappChatGrantEntity(
    data.id,
    data.accountId,
    data.chatId,
    data.chatKind,
    data.chatName ?? null,
    data.botId ?? null,
    data.grantedByBotId ?? null,
    new Date(data.grantedAt),
  );
}

function toChatRoute(
  accountId: string,
  data: WhatsappChatRouteResponseDto,
): WhatsappChatRouteEntity {
  return new WhatsappChatRouteEntity(
    accountId,
    data.chatId,
    data.chatKind,
    data.chatName ?? null,
    data.messageCount,
    data.lastAt ? new Date(data.lastAt) : null,
    data.grant ? toGrant(data.grant) : null,
    data.health,
  );
}

/**
 * The reader's own WhatsApp numbers: linked on one of their hosts by scanning a
 * QR code, paired again, and unlinked. What their bots read and send there
 * never passes through the console.
 */
@injectable()
export class WhatsappRepository {
  findAccounts(): Promise<WhatsappAccountEntity[]> {
    return callApi(WhatsappErrors.FETCH_ACCOUNTS_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.findWhatsappAccounts());
      return data.map(toAccount);
    });
  }

  /** Links a number on a host, or pairs the reader's number there again. */
  link(hostId: string, label?: string): Promise<WhatsappAccountEntity> {
    return callApi(WhatsappErrors.LINK_FAILED, async (api) => {
      const data = await api.body(
        heyApiSdk.linkWhatsapp({ body: { hostId, ...(label ? { label } : {}) } }),
      );
      return toAccount(data);
    });
  }

  /** Which of the reader's bots answers them on this number by default; null for none. */
  answerAs(id: string, answeringBotId: string | null): Promise<WhatsappAccountEntity> {
    return callApi(WhatsappErrors.UPDATE_FAILED, async (api) => {
      const data = await api.body(
        heyApiSdk.updateWhatsappAccount({ path: { id }, body: { answeringBotId } }),
      );
      return toAccount(data);
    });
  }

  /**
   * Names the reader's own number: this one sends it a six-digit code, to be
   * entered with {@link confirmOwner} within ten minutes. Asking again sends
   * a new code and the old one stops working; a confirmed number stays the
   * owner until another is confirmed. The code itself never comes back here.
   */
  requestOwner(id: string, phone: string): Promise<WhatsappAccountEntity> {
    return callApi(WhatsappErrors.OWNER_REQUEST_FAILED, async (api) => {
      const data = await api.body(
        heyApiSdk.requestWhatsappOwner({ path: { id }, body: { phone } }),
      );
      return toAccount(data);
    });
  }

  /**
   * Enters the code the reader's number received, which makes that number
   * the only one answered here. A wrong or expired code is WHATSAPP_011, no
   * number waiting WHATSAPP_012, and the fifth wrong one WHATSAPP_014.
   */
  confirmOwner(id: string, code: string): Promise<WhatsappAccountEntity> {
    return callApi(WhatsappErrors.OWNER_CONFIRM_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.confirmWhatsappOwner({ path: { id }, body: { code } }));
      return toAccount(data);
    });
  }

  /**
   * Says the reader's own number that moved to another phone is still them:
   * its messages are answered again. No owner confirmed is WHATSAPP_015.
   */
  trustOwner(id: string): Promise<WhatsappAccountEntity> {
    return callApi(WhatsappErrors.OWNER_TRUST_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.trustWhatsappOwner({ path: { id } }));
      return toAccount(data);
    });
  }

  /** Every chat a number has seen, newest first, then any it allows with no message kept. */
  findChats(accountId: string): Promise<WhatsappChatRouteEntity[]> {
    return callApi(WhatsappErrors.FETCH_CHATS_FAILED, async (api) => {
      const data = await api.body(heyApiSdk.findWhatsappChatRoutes({ path: { id: accountId } }));
      return data.map((row) => toChatRoute(accountId, row));
    });
  }

  /**
   * Who answers up to 200 of a number's chats from now on: no one, the
   * number's default, or one of the reader's bots. Answers every chat as it
   * is now.
   */
  /**
   * Who answers `chatIds` from now on. The API takes `WHATSAPP_ROUTE_CHATS_MAX`
   * chats a call, so a longer selection goes in turns of that many, and the
   * last answer, every chat of the number, is the one returned.
   */
  routeChats(
    accountId: string,
    chatIds: readonly string[],
    answer: WhatsappChatAnswer,
  ): Promise<WhatsappChatRouteEntity[]> {
    return callApi(WhatsappErrors.ROUTE_FAILED, async (api) => {
      let data: WhatsappChatRouteResponseDto[] = [];
      for (let at = 0; at < chatIds.length; at += WHATSAPP_ROUTE_CHATS_MAX) {
        data = await api.body(
          heyApiSdk.routeWhatsappChats({
            path: { id: accountId },
            body: {
              chatIds: chatIds.slice(at, at + WHATSAPP_ROUTE_CHATS_MAX),
              route: answer.kind,
              ...(answer.kind === 'bot' ? { botId: answer.botId } : {}),
            },
          }),
        );
      }
      return data.map((row) => toChatRoute(accountId, row));
    });
  }

  unlink(id: string): Promise<void> {
    return callApi(WhatsappErrors.UNLINK_FAILED, async (api) => {
      await api.result(heyApiSdk.removeWhatsappAccount({ path: { id } }));
    });
  }
}
