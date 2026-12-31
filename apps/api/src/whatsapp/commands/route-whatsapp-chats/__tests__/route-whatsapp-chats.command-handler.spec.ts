import type { AccessScope } from '@oppenheimer/backend-authz';
import { FakeClock, Time } from '@oppenheimer/backend-core';
import { newId } from '@oppenheimer/backend-ddd';
import { type BotId, WHATSAPP_CHAT_GRANTS_MAX } from '@oppenheimer/shared';
import { Some } from 'oxide.ts';
import { describe, expect, it } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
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
import { WhatsappChatGrantEntity } from '../../../domain/whatsapp-chat-grant.entity';
import { RouteWhatsappChatsCommand } from '../route-whatsapp-chats.command';
import { RouteWhatsappChatsCommandHandler } from '../route-whatsapp-chats.command-handler';

const NOW = new Date('2026-12-01T12:00:00.000Z');
const clock = new FakeClock(Time.fromDate(NOW));

/**
 * What a change of who answers asks of the write, and what it makes of its
 * refusal. Which grants a change writes is `whatsapp-chat-route.policy.spec.ts`'s;
 * the count and its lock are `whatsapp.integration.spec.ts`'s.
 */
const OWNER = '34600999888@s.whatsapp.net';
const FAMILY = '120363000000000001@g.us';
const scope: AccessScope = {
  userId: newId(),
  organizationId: newId(),
  teamIds: [],
  grants: new Map(),
  bypass: false,
};

function confirmedNumber(): WhatsappAccountEntity {
  const account = WhatsappAccountEntity.link({
    organizationId: scope.organizationId ?? testId(''),
    userId: scope.userId,
    hostId: newId(),
    label: 'Spare',
  });
  account.report({ state: 'connected', phone: '34600111222@s.whatsapp.net' }, NOW);
  const sent = account.nameOwner(OWNER, NOW);
  account.confirmOwner(sent?.code ?? '', NOW);
  return account;
}

function build(
  outcome: Awaited<ReturnType<WhatsappChatGrantRepositoryPort['route']>>,
  { isAllowed = false } = {},
) {
  const account = confirmedNumber();
  const grant = isAllowed
    ? WhatsappChatGrantEntity.allow({
        organizationId: account.organizationId,
        accountId: account.id,
        chatId: FAMILY,
        chatKind: 'group',
        chatName: 'Family',
        botId: null,
        grantedByBotId: null,
      })
    : null;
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
        grant,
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
    clock,
  );
  const allow = (botId: BotId | null = null) =>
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
    const botId = newId<BotId>();

    await allow(botId);

    expect(grants.route).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      { insert: [expect.objectContaining({ chatId: FAMILY, botId })], save: [], delete: [] },
      WHATSAPP_CHAT_GRANTS_MAX,
    );
  });

  it('dates a chat handed to another bot now', async () => {
    const { grants, allow } = build('routed', { isAllowed: true });
    const botId = newId<BotId>();

    await allow(botId);

    expect(grants.route).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      { insert: [], save: [expect.objectContaining({ botId, updatedAt: NOW })], delete: [] },
      WHATSAPP_CHAT_GRANTS_MAX,
    );
  });

  it('answers WHATSAPP_018 when the write would pass the number’s limit', async () => {
    await expect(build('limit_reached').allow()).rejects.toMatchObject({ code: 'WHATSAPP_018' });
  });
});
