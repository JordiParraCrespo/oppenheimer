import { randomUUID } from 'node:crypto';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { WHATSAPP_CHAT_GRANTS_MAX } from '@oppenheimer/shared';
import { Some } from 'oxide.ts';
import { describe, expect, it } from 'vitest';
import { queryBusFake } from '../../../../__tests__/nest-fakes.spec-support';
import {
  whatsappAccountRepositoryFake,
  whatsappChatGrantRepositoryFake,
  whatsappChatRouteRepositoryFake,
  whatsappMessageRepositoryFake,
} from '../../../__tests__/whatsapp-ports.spec-support';
import { WhatsappChatResolver } from '../../../application/whatsapp-chat.resolver';
import { WhatsappChatRoutesResolver } from '../../../application/whatsapp-chat-routes.resolver';
import type { WhatsappChatGrantRepositoryPort } from '../../../database/whatsapp-chat-grant.repository.port';
import { WhatsappAccountEntity } from '../../../domain/whatsapp-account.entity';
import { RouteWhatsappChatsCommand } from '../route-whatsapp-chats.command';
import { RouteWhatsappChatsCommandHandler } from '../route-whatsapp-chats.command-handler';

/**
 * What a change of who answers asks of the write, and what it makes of its
 * refusal. Which grants a change writes is `whatsapp-chat-route.policy.spec.ts`'s;
 * the count and its lock are `whatsapp.integration.spec.ts`'s.
 */
const OWNER = '34600999888@s.whatsapp.net';
const FAMILY = '120363000000000001@g.us';
const scope: AccessScope = {
  userId: randomUUID(),
  organizationId: randomUUID(),
  teamIds: [],
  grants: new Map(),
  bypass: false,
};

function confirmedNumber(): WhatsappAccountEntity {
  const account = WhatsappAccountEntity.link({
    organizationId: scope.organizationId ?? '',
    userId: scope.userId,
    hostId: randomUUID(),
    label: 'Spare',
  });
  account.report({ state: 'connected', phone: '34600111222@s.whatsapp.net' });
  const sent = account.nameOwner(OWNER, new Date());
  account.confirmOwner(sent?.code ?? '', new Date());
  return account;
}

function build(outcome: Awaited<ReturnType<WhatsappChatGrantRepositoryPort['route']>>) {
  const account = confirmedNumber();
  const messages = whatsappMessageRepositoryFake({ findUnanswered: async () => new Set() });
  const chats = new WhatsappChatResolver(
    whatsappAccountRepositoryFake({ findOwnById: async () => Some(account) }),
    messages,
  );
  const routes = whatsappChatRouteRepositoryFake({
    findByIds: async () => [
      {
        chatId: FAMILY,
        chatKind: 'group',
        chatName: 'Family',
        messageCount: 1,
        lastAt: null,
        grant: null,
        isOwner: false,
      },
    ],
  });
  const grants = whatsappChatGrantRepositoryFake({ route: async () => outcome });
  const handler = new RouteWhatsappChatsCommandHandler(
    new WhatsappChatRoutesResolver(chats, routes, messages),
    grants,
    // The named bot is one the caller may read.
    queryBusFake(async () => null),
  );
  const allow = (botId: string | null = null) =>
    handler.execute(
      new RouteWhatsappChatsCommand({
        scope,
        accountId: account.id,
        chatIds: [FAMILY],
        route: botId ? 'bot' : 'default',
        botId,
      }),
    );
  return { account, grants, allow };
}

describe('RouteWhatsappChatsCommandHandler', () => {
  it('hands the write the change and the most chats a number allows', async () => {
    const { account, grants, allow } = build('routed');

    await expect(allow()).resolves.toBeUndefined();

    expect(grants.route).toHaveBeenCalledExactlyOnceWith(
      { organizationId: account.organizationId, accountId: account.id },
      { insert: [expect.objectContaining({ chatId: FAMILY })], save: [], delete: [] },
      WHATSAPP_CHAT_GRANTS_MAX,
    );
  });

  it('hands the write the bot that was named', async () => {
    const { grants, allow } = build('routed');
    const botId = randomUUID();

    await allow(botId);

    expect(grants.route).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      { insert: [expect.objectContaining({ chatId: FAMILY, botId })], save: [], delete: [] },
      WHATSAPP_CHAT_GRANTS_MAX,
    );
  });

  it('answers WHATSAPP_018 when the write would pass the number’s limit', async () => {
    await expect(build('limit_reached').allow()).rejects.toMatchObject({ code: 'WHATSAPP_018' });
  });
});
