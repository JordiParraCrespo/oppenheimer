import {
  type BotId,
  type HostId,
  type OrganizationId,
  type UserId,
  WHATSAPP_ACCOUNTS_MAX,
} from '@oppenheimer/shared';
import { testId } from '../../__tests__/ids.spec-support';
import { queryBusFake } from '../../__tests__/nest-fakes.spec-support';
import { scopeResolverFake } from '../../__tests__/platform-fakes.spec-support';
import { WhatsappSendGuardResolver } from '../application/whatsapp-send-guard.resolver';
import { NotifyWhatsappOwnerCommand } from '../commands/notify-whatsapp-owner/notify-whatsapp-owner.command';
import { NotifyWhatsappOwnerCommandHandler } from '../commands/notify-whatsapp-owner/notify-whatsapp-owner.command-handler';
import {
  WHATSAPP_LATE_LINE,
  WHATSAPP_OWNER_MOVED_LINE,
  WHATSAPP_STOPPED_LINE,
  whatsappHelpLine,
} from '../domain/whatsapp-inbound.policy';
import {
  type WhatsappDeviceFake,
  type WhatsappMessageRepositoryFake,
  whatsappAccountRepositoryFake,
  whatsappChatGrantRepositoryFake,
  whatsappDeviceFake,
  whatsappMessageRepositoryFake,
} from './whatsapp-ports.spec-support';
import 'reflect-metadata';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { AppError, Duration, FakeClock, Time } from '@oppenheimer/backend-core';
import { None, Some } from 'oxide.ts';
import { describe, expect, it, vi } from 'vitest';
import { botPageOf, soleBotsOf } from '../../bots/__tests__/bot-page.spec-support';
import { storedBot } from '../../bots/__tests__/stored-bot.spec-support';
import type { BotEntity } from '../../bots/domain/bot.entity';
import { BOTS_READ_MAX } from '../../bots/domain/bot-list.policy';
import type { FindBotsQuery } from '../../bots/queries/find-bots/find-bots.query';
import { FindSoleBotsByNameQuery } from '../../bots/queries/find-sole-bots-by-name/find-sole-bots-by-name.query';
import type { HostAccessPort } from '../../hosts/application/access/host-access.port';
import { WhatsappAnswerResolver } from '../application/whatsapp-answer.resolver';
import { WhatsappAnsweringBotResolver } from '../application/whatsapp-answering-bot.resolver';
import type { WhatsappDevicePort } from '../application/whatsapp-device.port';
import { WhatsappReplyResolver } from '../application/whatsapp-reply.resolver';
import { LinkWhatsappCommand } from '../commands/link-whatsapp/link-whatsapp.command';
import { LinkWhatsappCommandHandler } from '../commands/link-whatsapp/link-whatsapp.command-handler';
import { ReactOnWhatsappCommand } from '../commands/react-on-whatsapp/react-on-whatsapp.command';
import { ReactOnWhatsappCommandHandler } from '../commands/react-on-whatsapp/react-on-whatsapp.command-handler';
import { ReceiveWhatsappMessagesCommand } from '../commands/receive-whatsapp-messages/receive-whatsapp-messages.command';
import { ReceiveWhatsappMessagesCommandHandler } from '../commands/receive-whatsapp-messages/receive-whatsapp-messages.command-handler';
import { RecordWhatsappStateCommand } from '../commands/record-whatsapp-state/record-whatsapp-state.command';
import { RecordWhatsappStateCommandHandler } from '../commands/record-whatsapp-state/record-whatsapp-state.command-handler';
import { ReplyOnWhatsappCommand } from '../commands/reply-on-whatsapp/reply-on-whatsapp.command';
import { ReplyOnWhatsappCommandHandler } from '../commands/reply-on-whatsapp/reply-on-whatsapp.command-handler';
import { SendWhatsappMessageCommand } from '../commands/send-whatsapp-message/send-whatsapp-message.command';
import { SendWhatsappMessageCommandHandler } from '../commands/send-whatsapp-message/send-whatsapp-message.command-handler';
import { UpdateWhatsappAccountCommand } from '../commands/update-whatsapp-account/update-whatsapp-account.command';
import { UpdateWhatsappAccountCommandHandler } from '../commands/update-whatsapp-account/update-whatsapp-account.command-handler';
import type { WhatsappAccountRepositoryPort } from '../database/whatsapp-account.repository.port';
import type { WhatsappChatGrantRepositoryPort } from '../database/whatsapp-chat-grant.repository.port';
import type {
  WhatsappMessageRepositoryPort,
  WhatsappMessagesOwed,
} from '../database/whatsapp-message.repository.port';
import type { WhatsappContactWroteDomainEvent } from '../domain/events/whatsapp-contact-wrote.domain-event';
import type { WhatsappOwnerWroteDomainEvent } from '../domain/events/whatsapp-owner-wrote.domain-event';
import { WhatsappAccountEntity } from '../domain/whatsapp-account.entity';
import { WhatsappChatGrantEntity } from '../domain/whatsapp-chat-grant.entity';
import type {
  WhatsappMessage,
  WhatsappMessageDraft,
  WhatsappStoredMessage,
} from '../domain/whatsapp-message.types';
import { receivedDraftOf } from '../domain/whatsapp-message-draft.factory';

const NOW = new Date('2026-12-01T12:00:00.000Z');
const clock = new FakeClock(Time.fromDate(NOW));

/**
 * The rules the module's handlers hold: one device per host, a pairing only
 * where there is no device to keep, the account as the record of what a host
 * may hold, every message acknowledged once kept, and a bot's send only from
 * a connected number under its day's share, with the host's refusals told in
 * the module's own words.
 */

const ORG = testId<OrganizationId>('0b3e2a1c-1111-4c5d-8e6f-70819203b4c5');
const USER = testId<UserId>('0b3e2a1c-2222-4c5d-8e6f-70819203b4c5');
const HOST = testId<HostId>('0b3e2a1c-3333-4c5d-8e6f-70819203b4c5');

function scopeOf(userId = USER, organizationId: OrganizationId | null = ORG): AccessScope {
  return { userId, organizationId, teamIds: [], grants: new Map(), bypass: false };
}

/** The accounts as rows in memory, owned the way the scoped repository owns them. */
function fakeAccounts(rows: WhatsappAccountEntity[] = []) {
  const repository = whatsappAccountRepositoryFake({
    findAllOwn: async (scope) =>
      rows.filter(
        (row) => row.userId === scope.userId && row.organizationId === scope.organizationId,
      ),
    findOwnById: async (scope, id) => {
      const row = rows.find(
        (item) =>
          item.id === id &&
          item.userId === scope.userId &&
          item.organizationId === scope.organizationId,
      );
      return row ? Some(row) : None;
    },
    findByHostForSystem: async (hostId) => {
      const row = rows.find((item) => item.hostId === hostId);
      return row ? Some(row) : None;
    },
    findByIdForSystem: async (organizationId, id) => {
      const row = rows.find((item) => item.id === id && item.organizationId === organizationId);
      return row ? Some(row) : None;
    },
    insert: vi.fn(async (account, limit) => {
      if (rows.some((row) => row.hostId === account.hostId)) return 'taken';
      if (rows.length >= limit) return 'limit_reached';
      rows.push(account);
      return 'inserted';
    }),
    save: vi.fn(async () => {}),
    saveRepair: vi.fn(async () => {}),
    saveAnswering: vi.fn(async () => {}),
    saveOwnerCode: vi.fn(async () => {}),
    saveOwner: vi.fn(async () => true),
    saveOwnerMoved: vi.fn(async () => true),
    saveOwnerTold: vi.fn(async () => true),
    saveOwnerTrusted: vi.fn(async () => {}),
    delete: vi.fn(async (account) => {
      rows.splice(rows.indexOf(account), 1);
    }),
  });
  return { repository, rows };
}

function fakeDevice(overrides: Partial<WhatsappDevicePort> = {}): WhatsappDeviceFake {
  return whatsappDeviceFake({
    reach: () => 'online',
    link: () => true,
    unlink: () => true,
    ...overrides,
  });
}

function fakeMessages(
  overrides: Partial<WhatsappMessageRepositoryPort> = {},
): WhatsappMessageRepositoryFake {
  return whatsappMessageRepositoryFake({
    insertMany: vi.fn(async () => []),
    recordBotSend: vi.fn(async () => {}),
    findById: vi.fn(async () => None),
    findByExternalIds: vi.fn(async () => []),
    findSwitchedBot: vi.fn(async () => None),
    pruneBefore: vi.fn(async () => 0),
    pruneBeyond: vi.fn(async () => 0),
    findChats: vi.fn(async () => []),
    findInChat: vi.fn(async () => []),
    search: vi.fn(async () => []),
    claimBotSend: vi.fn(async () => ({ outcome: 'claimed' as const, claimId: 'claim-1' })),
    releaseBotSend: vi.fn(async () => {}),
    findUnanswered: vi.fn(async () => new Set<string>()),
    findStored: vi.fn(async () => new Set<string>()),
    ...overrides,
  });
}

/** A message the store holds: Marta's text in her own chat, unless a test says otherwise. */
function storedMessage(over: Partial<WhatsappMessage> = {}): WhatsappMessage {
  return {
    id: '0b3e2a1c-9999-4c5d-8e6f-70819203b4c5',
    accountId: '0b3e2a1c-4444-4c5d-8e6f-70819203b4c5',
    organizationId: ORG,
    externalId: '3EB0',
    chatId: '34600333444@s.whatsapp.net',
    chatKind: 'direct',
    chatName: null,
    senderId: '34600333444@s.whatsapp.net',
    senderName: null,
    fromMe: false,
    text: 'Are we still on for Tuesday?',
    media: null,
    quotedId: null,
    sentAt: new Date('2026-11-18T12:00:00Z'),
    sentByBotId: null,
    voiceSeconds: null,
    transcript: null,
    ...over,
  };
}

/** The owner's bots, as the bots' queries answer them. */
function bots(...named: Array<{ id: BotId; name: string }>) {
  return named.map((bot) => storedBot({ ...bot, organizationId: ORG, createdByUserId: USER }));
}

/** The answering path over a query bus that lists `owned`, sending through `device`. */
function answersOf(
  messages: WhatsappMessageRepositoryPort,
  owned: BotEntity[] = [],
  device: WhatsappDevicePort = fakeDevice(),
  allowed: WhatsappChatGrantEntity[] = [],
  accounts: WhatsappAccountRepositoryPort = fakeAccounts().repository,
) {
  const queryBus = queryBusFake(
    vi.fn(async (query: FindBotsQuery | FindSoleBotsByNameQuery) =>
      query instanceof FindSoleBotsByNameQuery ? soleBotsOf(owned, query) : botPageOf(owned, query),
    ),
  );
  const scopes = scopeResolverFake({ resolve: vi.fn(async () => scopeOf()) });
  return new WhatsappAnswerResolver(
    queryBus,
    scopes,
    new WhatsappReplyResolver(device, messages),
    fakeGrants(allowed),
    accounts,
    messages,
  );
}

/** The chats a number allows, faked: read by chat or whole. */
function fakeGrants(allowed: WhatsappChatGrantEntity[] = []): WhatsappChatGrantRepositoryPort {
  return whatsappChatGrantRepositoryFake({
    findAll: vi.fn(async () => allowed),
    save: vi.fn(async () => {}),
    findByChat: vi.fn(async (_of, chatId: string) => {
      const grant = allowed.find((each) => each.chatId === chatId);
      return grant ? Some(grant) : None;
    }),
  });
}

/** A chat the number allows, answered by `botId` (null: the number's default). */
function grant(
  chatId: string,
  chatKind: 'direct' | 'group',
  botId: BotId | null,
): WhatsappChatGrantEntity {
  return WhatsappChatGrantEntity.allow({
    organizationId: ORG,
    accountId: 'account',
    chatId,
    chatKind,
    chatName: chatKind === 'group' ? 'Family' : null,
    botId,
    grantedByBotId: null,
  });
}

const hosts: HostAccessPort = { assertUsable: vi.fn(async () => ({ probedTools: null })) };

function account(props: { userId?: UserId; status?: 'connected' | 'logged_out' } = {}) {
  const linked = WhatsappAccountEntity.link({
    organizationId: ORG,
    userId: props.userId ?? USER,
    hostId: HOST,
    label: 'Spare',
  });
  if (props.status)
    linked.report({ state: props.status, phone: '34600111222@s.whatsapp.net' }, NOW);
  return linked;
}

async function codeOf(promise: Promise<unknown>): Promise<string | undefined> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof AppError) return error.code;
    throw error;
  }
  return undefined;
}

describe('LinkWhatsappCommandHandler', () => {
  it('links a new number on the host and asks the runner to pair', async () => {
    const accounts = fakeAccounts();
    const device = fakeDevice();
    const handler = new LinkWhatsappCommandHandler(hosts, device, accounts.repository, clock);

    const id = await handler.execute(
      new LinkWhatsappCommand({ scope: scopeOf(), hostId: HOST, label: 'Spare' }),
    );

    expect(accounts.rows).toHaveLength(1);
    expect(accounts.rows[0]).toMatchObject({ id, status: 'pairing', label: 'Spare' });
    expect(device.link).toHaveBeenCalledWith(HOST);
    // Written once: a number just added is not then paired again.
    expect(accounts.repository.saveRepair).not.toHaveBeenCalled();
  });

  it('pairs the caller’s logged-out number again, and leaves a connected one alone', async () => {
    const loggedOut = fakeAccounts([account({ status: 'logged_out' })]);
    const device = fakeDevice();
    await new LinkWhatsappCommandHandler(hosts, device, loggedOut.repository, clock).execute(
      new LinkWhatsappCommand({ scope: scopeOf(), hostId: HOST }),
    );
    expect(loggedOut.rows[0]).toMatchObject({ status: 'pairing', updatedAt: NOW });
    expect(device.link).toHaveBeenCalledTimes(1);

    const connected = fakeAccounts([account({ status: 'connected' })]);
    const quiet = fakeDevice();
    await new LinkWhatsappCommandHandler(hosts, quiet, connected.repository, clock).execute(
      new LinkWhatsappCommand({ scope: scopeOf(), hostId: HOST }),
    );
    expect(connected.rows[0]?.status).toBe('connected');
    expect(quiet.link).not.toHaveBeenCalled();
  });

  // What breaks this: the second of two first links on a host answering with
  // the database's refusal instead of what a link right after the first gets.
  it('answers the later of two first links at once as one that came after', async () => {
    const linkBoth = (accounts: ReturnType<typeof fakeAccounts>, users: [string, string]) =>
      Promise.allSettled(
        users.map((user) =>
          new LinkWhatsappCommandHandler(hosts, fakeDevice(), accounts.repository, clock).execute(
            new LinkWhatsappCommand({ scope: scopeOf(testId(user)), hostId: HOST }),
          ),
        ),
      );

    const own = fakeAccounts();
    const twice = await linkBoth(own, [USER, USER]);
    expect(own.repository.insert).toHaveBeenCalledTimes(2);
    const id = own.rows[0]?.id;
    expect(twice).toEqual([
      { status: 'fulfilled', value: id },
      { status: 'fulfilled', value: id },
    ]);

    const shared = fakeAccounts();
    const [, late] = await linkBoth(shared, [USER, 'someone-else']);
    expect(shared.repository.insert).toHaveBeenCalledTimes(2);
    expect(late).toMatchObject({ status: 'rejected', reason: { code: 'WHATSAPP_006' } });
  });

  it('refuses one more number than a person may link, pairing nothing', async () => {
    const full = fakeAccounts(
      Array.from({ length: WHATSAPP_ACCOUNTS_MAX }, (_, n) =>
        WhatsappAccountEntity.link({
          organizationId: ORG,
          userId: USER,
          hostId: testId(`host-${n}`),
          label: 'Spare',
        }),
      ),
    );
    const device = fakeDevice();
    expect(
      await codeOf(
        new LinkWhatsappCommandHandler(hosts, device, full.repository, clock).execute(
          new LinkWhatsappCommand({ scope: scopeOf(), hostId: HOST }),
        ),
      ),
    ).toBe('WHATSAPP_003');
    expect(device.link).not.toHaveBeenCalled();
    expect(full.rows).toHaveLength(WHATSAPP_ACCOUNTS_MAX);
  });

  it('refuses a host holding someone else’s number, an offline host and an older runner', async () => {
    const taken = fakeAccounts([account({ userId: testId('someone-else') })]);
    expect(
      await codeOf(
        new LinkWhatsappCommandHandler(hosts, fakeDevice(), taken.repository, clock).execute(
          new LinkWhatsappCommand({ scope: scopeOf(), hostId: HOST }),
        ),
      ),
    ).toBe('WHATSAPP_006');

    const offline = fakeDevice({ reach: () => 'offline' });
    expect(
      await codeOf(
        new LinkWhatsappCommandHandler(hosts, offline, fakeAccounts().repository, clock).execute(
          new LinkWhatsappCommand({ scope: scopeOf(), hostId: HOST }),
        ),
      ),
    ).toBe('WHATSAPP_004');

    const older = fakeDevice({ reach: () => 'unsupported' });
    expect(
      await codeOf(
        new LinkWhatsappCommandHandler(hosts, older, fakeAccounts().repository, clock).execute(
          new LinkWhatsappCommand({ scope: scopeOf(), hostId: HOST }),
        ),
      ),
    ).toBe('WHATSAPP_005');
  });
});

describe('RecordWhatsappStateCommandHandler', () => {
  it('keeps the host’s report on the number linked there', async () => {
    const accounts = fakeAccounts([account()]);
    const handler = new RecordWhatsappStateCommandHandler(accounts.repository, fakeDevice(), clock);
    await handler.execute(
      new RecordWhatsappStateCommand({
        hostId: HOST,
        report: {
          type: 'whatsapp.state',
          state: 'pairing',
          qr: '2@abc',
          qrExpiresAt: '2026-10-30T10:00:20Z',
        },
      }),
    );
    expect(accounts.rows[0]).toMatchObject({ status: 'pairing', qr: '2@abc' });
    expect(accounts.repository.save).toHaveBeenCalled();
  });

  it('unlinks a device the host holds for a number nobody links any more', async () => {
    const device = fakeDevice();
    const handler = new RecordWhatsappStateCommandHandler(fakeAccounts().repository, device, clock);
    await handler.execute(
      new RecordWhatsappStateCommand({
        hostId: HOST,
        report: { type: 'whatsapp.state', state: 'connected' },
      }),
    );
    await handler.execute(
      new RecordWhatsappStateCommand({
        hostId: HOST,
        report: { type: 'whatsapp.state', state: 'unlinked' },
      }),
    );
    expect(device.unlink).toHaveBeenCalledTimes(1);
  });
});

describe('ReceiveWhatsappMessagesCommandHandler', () => {
  const inbound = {
    key: '34600333444@s.whatsapp.net/3EB0',
    id: '3EB0',
    chatId: '34600333444@s.whatsapp.net',
    chatKind: 'direct' as const,
    senderId: '34600333444@s.whatsapp.net',
    senderName: 'Marta',
    fromMe: false,
    text: 'Are we still on for Tuesday?',
    sentAt: NOW.toISOString(),
  };

  it('keeps the messages for the number on the host, prunes old ones, and acks every key', async () => {
    const messages = fakeMessages();
    const linked = account();
    const handler = new ReceiveWhatsappMessagesCommandHandler(
      fakeAccounts([linked]).repository,
      messages,
      answersOf(messages),
      clock,
    );

    const keys = await handler.execute(
      new ReceiveWhatsappMessagesCommand({ hostId: HOST, messages: [inbound] }),
    );

    expect(keys).toEqual([inbound.key]);
    expect(messages.insertMany.mock.calls[0]?.[0]).toEqual([
      expect.objectContaining({
        accountId: linked.id,
        externalId: '3EB0',
        senderName: 'Marta',
        sentByBotId: null,
      }),
    ]);
    expect(messages.pruneBefore).toHaveBeenCalledWith(
      { organizationId: ORG, accountId: linked.id },
      expect.any(Date),
      500,
    );
    expect(messages.pruneBeyond).toHaveBeenCalledWith(
      { organizationId: ORG, accountId: linked.id },
      50_000,
      500,
    );
  });

  it('acks and drops messages for a host with no linked number', async () => {
    const messages = fakeMessages();
    const handler = new ReceiveWhatsappMessagesCommandHandler(
      fakeAccounts().repository,
      messages,
      answersOf(messages),
      clock,
    );
    await expect(
      handler.execute(new ReceiveWhatsappMessagesCommand({ hostId: HOST, messages: [inbound] })),
    ).resolves.toEqual([inbound.key]);
    expect(messages.insertMany).not.toHaveBeenCalled();
  });
});

describe('SendWhatsappMessageCommandHandler', () => {
  const chat = {
    chatId: '34600333444@s.whatsapp.net',
    chatKind: 'direct' as const,
    chatName: 'Marta',
  };
  const command = (accountId: string) =>
    new SendWhatsappMessageCommand({
      scope: scopeOf(),
      accountId,
      chat,
      text: 'Tuesday works.',
      botId: testId('bot-1'),
    });

  // What breaks this: a bot writing again to someone who said "stop", or
  // nudging a chat again and again while nobody answers.
  it('refuses to write to a person who asked it to stop, or into a chat that stopped answering', async () => {
    const linked = account({ status: 'connected' });
    const device = fakeDevice();
    const stopped = grant(chat.chatId, 'direct', null);
    stopped.stop(NOW);
    const refused = (messages: WhatsappMessageRepositoryPort, grants = fakeGrants()) =>
      codeOf(
        new SendWhatsappMessageCommandHandler(
          fakeAccounts([linked]).repository,
          messages,
          device,
          new WhatsappSendGuardResolver(messages, grants),
          clock,
        ).execute(command(linked.id)),
      );
    expect(await refused(fakeMessages(), fakeGrants([stopped]))).toBe('WHATSAPP_020');
    const silent = fakeMessages({ findUnanswered: vi.fn(async () => new Set([chat.chatId])) });
    expect(await refused(silent)).toBe('WHATSAPP_019');
    expect(device.send).not.toHaveBeenCalled();
  });

  // What breaks this: a refused send that spends the day's share, or one that may
  // have gone giving its place to another.
  it.each([
    ['refused', { kind: 'failed' as const, code: 'X' }, true],
    ['never handed to the host', { kind: 'host_offline' as const }, true],
    ['left unanswered', { kind: 'timed_out' as const }, false],
  ])('settles the place of a send %s', async (_label, outcome, givenBack) => {
    const linked = account({ status: 'connected' });
    const messages = fakeMessages();
    const ending = await codeOf(
      new SendWhatsappMessageCommandHandler(
        fakeAccounts([linked]).repository,
        messages,
        fakeDevice({ send: vi.fn(async () => outcome) }),
        new WhatsappSendGuardResolver(messages, fakeGrants()),
        clock,
      ).execute(command(linked.id)),
    );
    expect(ending).toMatch(/^WHATSAPP_/);
    expect(vi.mocked(messages.releaseBotSend).mock.calls.map(([, claimId]) => claimId)).toEqual(
      givenBack ? ['claim-1'] : [],
    );
  });

  it('sends from a connected number and keeps the message as the bot’s', async () => {
    const linked = account({ status: 'connected' });
    const messages = fakeMessages();
    const device = fakeDevice({
      send: vi.fn(async () => ({ kind: 'sent' as const, id: '3EB1', sentAt: NOW })),
    });
    const handler = new SendWhatsappMessageCommandHandler(
      fakeAccounts([linked]).repository,
      messages,
      device,
      new WhatsappSendGuardResolver(messages, fakeGrants()),
      clock,
    );

    await expect(handler.execute(command(linked.id))).resolves.toBe('3EB1');
    expect(device.send).toHaveBeenCalledWith(HOST, chat.chatId, 'Tuesday works.');
    expect(messages.recordBotSend.mock.calls[0]?.[1]).toBe('claim-1');
    expect(messages.recordBotSend.mock.calls[0]?.[0]).toMatchObject({
      externalId: '3EB1',
      fromMe: true,
      sentByBotId: 'bot-1',
    });
  });

  it('refuses a number that is not connected, past the day’s share, and the host’s own budget', async () => {
    const pairing = account();
    const device = fakeDevice();
    expect(
      await codeOf(
        new SendWhatsappMessageCommandHandler(
          fakeAccounts([pairing]).repository,
          fakeMessages(),
          device,
          new WhatsappSendGuardResolver(fakeMessages(), fakeGrants()),
          clock,
        ).execute(command(pairing.id)),
      ),
    ).toBe('WHATSAPP_007');

    const busy = account({ status: 'connected' });
    const full = fakeMessages({
      claimBotSend: vi.fn(async () => ({ outcome: 'over_cap' as const, sentInWindow: 100 })),
    });
    expect(
      await codeOf(
        new SendWhatsappMessageCommandHandler(
          fakeAccounts([busy]).repository,
          full,
          device,
          new WhatsappSendGuardResolver(full, fakeGrants()),
          clock,
        ).execute(command(busy.id)),
      ),
    ).toBe('WHATSAPP_009');
    expect(device.send).not.toHaveBeenCalled();

    const budget = fakeDevice({
      send: vi.fn(async () => ({ kind: 'failed' as const, code: 'WA_004' })),
    });
    expect(
      await codeOf(
        new SendWhatsappMessageCommandHandler(
          fakeAccounts([busy]).repository,
          fakeMessages(),
          budget,
          new WhatsappSendGuardResolver(fakeMessages(), fakeGrants()),
          clock,
        ).execute(command(busy.id)),
      ),
    ).toBe('WHATSAPP_009');
  });

  describe('a voice note', () => {
    const audio = Buffer.from('OggS-spoken');
    const spoken = (accountId: string) =>
      new SendWhatsappMessageCommand({
        scope: scopeOf(),
        accountId,
        chat,
        text: 'Tuesday works.',
        botId: testId('bot-1'),
        voice: { audio, seconds: 3 },
      });

    // What breaks this: a voice note sent as a text, or kept with its audio, or
    // read back by the bot as "[audio]" it cannot tell it said.
    it('goes to the host as audio, never as text, and is kept as a voice note saying the text', async () => {
      const linked = account({ status: 'connected' });
      const messages = fakeMessages();
      const device = fakeDevice({
        sendVoice: vi.fn(async () => ({ kind: 'sent' as const, id: '3EB9', sentAt: NOW })),
      });
      const handler = new SendWhatsappMessageCommandHandler(
        fakeAccounts([linked]).repository,
        messages,
        device,
        new WhatsappSendGuardResolver(messages, fakeGrants()),
        clock,
      );

      await expect(handler.execute(spoken(linked.id))).resolves.toBe('3EB9');
      expect(device.sendVoice).toHaveBeenCalledWith(HOST, chat.chatId, audio, 3);
      expect(device.send).not.toHaveBeenCalled();
      expect(messages.recordBotSend.mock.calls[0]?.[0]).toMatchObject({
        externalId: '3EB9',
        fromMe: true,
        sentByBotId: 'bot-1',
        text: '',
        media: 'audio',
        voiceSeconds: 3,
        transcript: 'Tuesday works.',
      });
    });

    // What breaks this: speaking getting round the day's share a text spends.
    it('spends the day’s share a text does, and is refused past it before reaching the host', async () => {
      const busy = account({ status: 'connected' });
      const device = fakeDevice();
      expect(
        await codeOf(
          new SendWhatsappMessageCommandHandler(
            fakeAccounts([busy]).repository,
            fakeMessages({
              claimBotSend: vi.fn(async () => ({
                outcome: 'over_cap' as const,
                sentInWindow: 100,
              })),
            }),
            device,
            new WhatsappSendGuardResolver(
              fakeMessages({
                claimBotSend: vi.fn(async () => ({
                  outcome: 'over_cap' as const,
                  sentInWindow: 100,
                })),
              }),
              fakeGrants(),
            ),
            clock,
          ).execute(spoken(busy.id)),
        ),
      ).toBe('WHATSAPP_009');
      expect(device.sendVoice).not.toHaveBeenCalled();
    });

    it('says a runner too old to send voice notes is one to update, and keeps nothing', async () => {
      const linked = account({ status: 'connected' });
      const messages = fakeMessages();
      const refusal = await new SendWhatsappMessageCommandHandler(
        fakeAccounts([linked]).repository,
        messages,
        fakeDevice({ sendVoice: vi.fn(async () => ({ kind: 'not_supported' as const })) }),
        new WhatsappSendGuardResolver(messages, fakeGrants()),
        clock,
      )
        .execute(spoken(linked.id))
        .catch((error) => error);
      expect(refusal).toMatchObject({ code: 'WHATSAPP_005' });
      expect(refusal.detail).toContain('voice notes');
      expect(messages.recordBotSend).not.toHaveBeenCalled();
    });

    it('answers audio the host would not send, and WhatsApp refusing it, as WHATSAPP_008, keeping nothing', async () => {
      const linked = account({ status: 'connected' });
      for (const code of ['WA_008', 'WA_006', 'WA_003']) {
        const messages = fakeMessages();
        const refusal = await new SendWhatsappMessageCommandHandler(
          fakeAccounts([linked]).repository,
          messages,
          fakeDevice({
            sendVoice: vi.fn(async () => ({ kind: 'failed' as const, code, detail: 'refused' })),
          }),
          new WhatsappSendGuardResolver(messages, fakeGrants()),
          clock,
        )
          .execute(spoken(linked.id))
          .catch((error) => error);
        expect(refusal).toMatchObject({ code: 'WHATSAPP_008', extensions: { upstreamCode: code } });
        expect(messages.recordBotSend).not.toHaveBeenCalled();
      }
    });
  });

  it('treats someone else’s number as not linked', async () => {
    const theirs = account({ userId: testId('someone-else'), status: 'connected' });
    expect(
      await codeOf(
        new SendWhatsappMessageCommandHandler(
          fakeAccounts([theirs]).repository,
          fakeMessages(),
          fakeDevice(),
          new WhatsappSendGuardResolver(fakeMessages(), fakeGrants()),
          clock,
        ).execute(command(theirs.id)),
      ),
    ).toBe('WHATSAPP_001');
  });
});

describe('ReceiveWhatsappMessagesCommandHandler, the owner’s messages', () => {
  const OWNER = '34600999888@s.whatsapp.net';
  const DEFAULT_BOT = testId<BotId>('bot-default');
  const SHOP = { id: testId<BotId>('bot-shop'), name: 'Shop' };

  function owned() {
    const linked = account({ status: 'connected' });
    const named = linked.nameOwner(OWNER, NOW);
    linked.confirmOwner(named?.code ?? '', NOW);
    linked.answerAs(DEFAULT_BOT, NOW);
    return linked;
  }

  const fromOwner = (id: string, text: string) => ({
    key: `${OWNER}/${id}`,
    id,
    chatId: OWNER,
    chatKind: 'direct' as const,
    senderId: OWNER,
    fromMe: false,
    text,
    sentAt: NOW.toISOString(),
  });

  /**
   * The store, faked: each new message gets a row and a seq, and the owner's
   * are placed as the stored switches would place them (the SQL itself is
   * `whatsapp.integration.spec.ts`'s); the events staged are kept.
   */
  function storing() {
    const staged: WhatsappOwnerWroteDomainEvent[] = [];
    const messages = fakeMessages({
      insertMany: vi.fn(
        async (drafts: readonly WhatsappMessageDraft[], owed?: WhatsappMessagesOwed) =>
          drafts.map((draft, index) => {
            const seq = String(index + 1);
            const place =
              owed?.isOwners(draft) === true
                ? {
                    botId: draft.switchesToBotId ?? owed.answeringBotId,
                    startsAt: draft.switchesToBotId ? seq : '0',
                  }
                : null;
            const stored: WhatsappStoredMessage = { ...draft, id: `row-${seq}`, seq, place };
            const event = place ? owed?.eventFor(stored, place) : null;
            if (event) staged.push(event as WhatsappOwnerWroteDomainEvent);
            return stored;
          }),
      ),
    });
    return { messages, staged };
  }

  async function receive(owners: BotEntity[], ...texts: string[]) {
    const { messages, staged } = storing();
    const device = fakeDevice({
      send: vi.fn(async () => ({ kind: 'sent' as const, id: 'out', sentAt: NOW })),
    });
    const answers = answersOf(messages, owners, device);
    await new ReceiveWhatsappMessagesCommandHandler(
      fakeAccounts([owned()]).repository,
      messages,
      answers,
      clock,
    ).execute(
      new ReceiveWhatsappMessagesCommand({
        hostId: HOST,
        messages: texts.map((text, index) => fromOwner(`M${index}`, text)),
      }),
    );
    const drafts = messages.insertMany.mock.calls[0]?.[0] ?? [];
    return { staged, drafts, device };
  }

  // What breaks this: the owner's message never waking a bot, or "Shop:" reaching the default.
  it('stages one event per message, for the bot a "Name:" switched to, without the prefix', async () => {
    const { staged, drafts } = await receive(bots(SHOP), 'Shop: what sold?', 'and yesterday?');
    expect(drafts[0]?.switchesToBotId).toBe(SHOP.id);
    expect(staged.map((event) => [event.botId, event.text, event.startsHere])).toEqual([
      [SHOP.id, 'what sold?', true],
      [DEFAULT_BOT, 'and yesterday?', false],
    ]);
  });

  // What breaks this: the owner's quoted reply to an older bubble reaching the
  // bot as a bare line it reads as a correction of the request in flight, or
  // the lookup leaving the chat or the number it was asked about.
  it('carries the words of the message the owner’s reply quotes, from the batch or the chat’s store', async () => {
    const { messages, staged } = storing();
    const kept = [
      storedMessage({
        chatId: OWNER,
        externalId: 'BOT-REPLY-1',
        text: 'Three flights: 08:10 for 120 €, 13:40 for 95 €.',
      }),
      storedMessage({
        chatId: OWNER,
        externalId: 'VOICE-1',
        text: '',
        transcript: 'Book the 13:40 one',
      }),
    ];
    messages.findByExternalIds.mockImplementation(async (_ref, asked) =>
      kept.filter((message) =>
        asked.some(
          (each) => each.chatId === message.chatId && each.externalId === message.externalId,
        ),
      ),
    );
    await new ReceiveWhatsappMessagesCommandHandler(
      fakeAccounts([owned()]).repository,
      messages,
      answersOf(messages, bots(SHOP)),
      clock,
    ).execute(
      new ReceiveWhatsappMessagesCommand({
        hostId: HOST,
        messages: [
          { ...fromOwner('M0', 'Which one was the cheapest?'), quotedId: 'BOT-REPLY-1' },
          { ...fromOwner('M1', 'And the hotel?'), quotedId: 'GONE' },
          fromOwner('M2', 'Thanks'),
          { ...fromOwner('M3', 'Is that one direct?'), quotedId: 'M2' },
          // A voice note resent after a reconnect: in the batch with no words, heard before.
          fromOwner('VOICE-1', ''),
          { ...fromOwner('M4', 'And a window seat'), quotedId: 'VOICE-1' },
        ],
      }),
    );
    expect(messages.findByExternalIds.mock.calls[0]?.[0]).toMatchObject({
      organizationId: ORG,
    });
    expect(staged.map((event) => [event.text, event.repliesTo])).toEqual([
      ['Which one was the cheapest?', 'Three flights: 08:10 for 120 €, 13:40 for 95 €.'],
      ['And the hotel?', null],
      ['Thanks', null],
      ['Is that one direct?', 'Thanks'],
      ['And a window seat', 'Book the 13:40 one'],
    ]);
  });

  // What breaks this: "Note: …" or "Re: …" eaten as a switch to nobody.
  it('keeps a "Name:" that names no bot as an ordinary message, prefix and all', async () => {
    const { staged, drafts } = await receive(bots(SHOP), 'Note: buy milk');
    expect(drafts[0]?.switchesToBotId).toBeNull();
    expect(staged[0]).toMatchObject({ botId: DEFAULT_BOT, text: 'Note: buy milk' });
  });

  // What breaks this: an ambiguous name silently picking one of two bots.
  it('switches to neither of two bots that share the name', async () => {
    const { staged, drafts } = await receive(
      bots(SHOP, { id: testId('bot-shop-2'), name: 'shop' }),
      'Shop: what sold?',
    );
    expect(drafts[0]?.switchesToBotId).toBeNull();
    expect(staged[0]).toMatchObject({ botId: DEFAULT_BOT, text: 'Shop: what sold?' });
  });

  // What breaks this: "Name:" looked up among the first thousand of the
  // owner's bots, so a bot past them is no one's, a name two bots share across
  // that line switches to the one the list held, and /help names no bot.
  it('switches to a bot and names the chat’s bot past any list, and to neither of two across it', async () => {
    const fillers = Array.from({ length: BOTS_READ_MAX }, (_, at) => ({
      id: testId<BotId>(`filler-${at}`),
      name: `Filler ${at}`,
    }));
    const late = await receive(
      bots(...fillers, SHOP, { id: DEFAULT_BOT, name: 'Desk' }),
      'Shop: what sold?',
      '/help',
    );
    expect(late.drafts[0]?.switchesToBotId).toBe(SHOP.id);
    await vi.waitFor(() =>
      expect(late.device.send).toHaveBeenCalledWith(HOST, OWNER, whatsappHelpLine('Desk'), {
        id: 'M1',
        senderId: OWNER,
      }),
    );

    const shared = await receive(
      bots(SHOP, ...fillers, { id: testId('bot-shop-2'), name: 'shop' }),
      'Shop: what sold?',
    );
    expect(shared.drafts[0]?.switchesToBotId).toBeNull();
  });

  // What breaks this: a phone back online after an hour replays the owner's
  // old messages, and the bot acts on each as if it were said now.
  it('wakes nobody for the owner’s late messages and says so once, quoting the newest', async () => {
    const { messages, staged } = storing();
    const device = fakeDevice({
      send: vi.fn(async () => ({ kind: 'sent' as const, id: 'out', sentAt: NOW })),
    });
    const hourAgo = clock.now().subtract(Duration.hours(1)).toDate().toISOString();
    await new ReceiveWhatsappMessagesCommandHandler(
      fakeAccounts([owned()]).repository,
      messages,
      answersOf(messages, bots(SHOP), device),
      clock,
    ).execute(
      new ReceiveWhatsappMessagesCommand({
        hostId: HOST,
        messages: [
          { ...fromOwner('M0', 'deploy it'), sentAt: hourAgo },
          { ...fromOwner('M1', 'now please'), sentAt: hourAgo },
        ],
      }),
    );

    expect(staged).toEqual([]);
    await vi.waitFor(() => expect(device.send).toHaveBeenCalledTimes(1));
    expect(device.send).toHaveBeenCalledWith(HOST, OWNER, WHATSAPP_LATE_LINE, {
      id: 'M1',
      senderId: OWNER,
    });
  });

  // What breaks this: someone holding the owner's SIM in a new phone driving
  // the bot as the owner, or being told on every message.
  it('holds the owner once their number moved to another phone, telling them once, until they trust it', async () => {
    const moved = owned();
    expect(
      moved.ownerMoved([{ phone: OWNER, at: clock.now().add(Duration.seconds(1)).toDate() }]),
    ).toBe(true);
    const { messages, staged } = storing();
    const device = fakeDevice({
      send: vi.fn(async () => ({ kind: 'sent' as const, id: 'out', sentAt: NOW })),
    });
    const handler = new ReceiveWhatsappMessagesCommandHandler(
      fakeAccounts([moved]).repository,
      messages,
      answersOf(messages, bots(SHOP), device),
      clock,
    );
    for (const id of ['M0', 'M1']) {
      await handler.execute(
        new ReceiveWhatsappMessagesCommand({ hostId: HOST, messages: [fromOwner(id, 'deploy')] }),
      );
    }

    expect(staged).toEqual([]);
    await vi.waitFor(() =>
      expect(device.send).toHaveBeenCalledWith(HOST, OWNER, WHATSAPP_OWNER_MOVED_LINE, undefined),
    );
    expect(device.send).toHaveBeenCalledTimes(1);

    moved.trustOwner(clock.now().add(Duration.seconds(2)).toDate());
    expect(moved.isOwnerHeld).toBe(false);
    // A replayed older move does not hold them again.
    expect(
      moved.ownerMoved([{ phone: OWNER, at: clock.now().add(Duration.seconds(1)).toDate() }]),
    ).toBe(false);
  });

  // What breaks this: two batches at once each telling the owner their number moved.
  it('says the owner moved only from the batch that recorded saying it', async () => {
    const moved = owned();
    moved.ownerMoved([{ phone: OWNER, at: clock.now().add(Duration.seconds(1)).toDate() }]);
    const { messages } = storing();
    const device = fakeDevice({
      send: vi.fn(async () => ({ kind: 'sent' as const, id: 'out', sentAt: NOW })),
    });
    const saveOwnerTold = vi.fn(async () => false);
    const accounts = whatsappAccountRepositoryFake({ saveOwnerTold });
    const answers = answersOf(messages, bots(SHOP), device, [], accounts);
    await new ReceiveWhatsappMessagesCommandHandler(
      fakeAccounts([moved]).repository,
      messages,
      answers,
      clock,
    ).execute(
      new ReceiveWhatsappMessagesCommand({ hostId: HOST, messages: [fromOwner('M0', 'deploy')] }),
    );
    await vi.waitFor(() => expect(saveOwnerTold).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(device.send).not.toHaveBeenCalled();
  });

  it('answers a bare "Name:" with who the chat talks to now, and wakes nobody', async () => {
    const { staged, drafts, device } = await receive(bots(SHOP), 'Shop:');
    expect(drafts[0]?.switchesToBotId).toBe(SHOP.id);
    expect(staged).toEqual([]);
    // The fixed line goes out after intake, unawaited.
    await vi.waitFor(() =>
      expect(device.send).toHaveBeenCalledWith(HOST, OWNER, 'Now talking to Shop.', {
        id: 'M0',
        senderId: OWNER,
      }),
    );
  });
});

describe('ReceiveWhatsappMessagesCommandHandler, the chats a number allows', () => {
  const OWNER = '34600999888@s.whatsapp.net';
  const NUMBER = '34611000000@s.whatsapp.net';
  const GROUP = '120363000000000001@g.us';
  const MARTA = '34600111333@s.whatsapp.net';

  function owned(defaultBot: BotId | null) {
    const linked = account({ status: 'connected' });
    linked.report({ state: 'connected', phone: NUMBER }, NOW);
    const named = linked.nameOwner(OWNER, NOW);
    linked.confirmOwner(named?.code ?? '', NOW);
    linked.answerAs(defaultBot, NOW);
    return linked;
  }

  const inbound = (
    id: string,
    chatId: string,
    overrides: Partial<ReceiveWhatsappMessagesCommand['messages'][number]> = {},
  ) => ({
    key: `${chatId}/${id}`,
    id,
    chatId,
    chatKind: chatId.endsWith('@g.us') ? ('group' as const) : ('direct' as const),
    chatName: chatId.endsWith('@g.us') ? 'Family' : undefined,
    senderId: MARTA,
    senderName: 'Marta',
    fromMe: false,
    text: `message ${id}`,
    sentAt: NOW.toISOString(),
    ...overrides,
  });

  async function receive(
    defaultBot: BotId | null,
    allowed: WhatsappChatGrantEntity[],
    ...messages: ReturnType<typeof inbound>[]
  ) {
    return (await receiveOn(defaultBot, allowed, fakeDevice(), ...messages)).staged;
  }

  async function receiveOn(
    defaultBot: BotId | null,
    allowed: WhatsappChatGrantEntity[],
    device: WhatsappDevicePort,
    ...messages: ReturnType<typeof inbound>[]
  ) {
    const staged: unknown[] = [];
    const store = fakeMessages({
      insertMany: vi.fn(
        async (drafts: readonly WhatsappMessageDraft[], owed?: WhatsappMessagesOwed) =>
          drafts.map((draft, index) => {
            const stored: WhatsappStoredMessage = {
              ...draft,
              id: `row-${index + 1}`,
              seq: String(index + 1),
              place: null,
            };
            const event = owed?.contactEventFor?.(stored);
            if (event) staged.push(event);
            return stored;
          }),
      ),
    });
    await new ReceiveWhatsappMessagesCommandHandler(
      fakeAccounts([owned(defaultBot)]).repository,
      store,
      answersOf(store, [], device, allowed),
      clock,
    ).execute(new ReceiveWhatsappMessagesCommand({ hostId: HOST, messages }));
    return { staged: staged as WhatsappContactWroteDomainEvent[] };
  }

  // What breaks this: a bot answering "stop" with more messages, or a person
  // who wrote again after a stop left unanswered for good.
  it('keeps a person’s stop with one line and no wake, and clears it when they write again', async () => {
    const marta = grant(MARTA, 'direct', null);
    const device = fakeDevice({
      send: vi.fn(async () => ({ kind: 'sent' as const, id: 'out', sentAt: NOW })),
    });
    const stop = await receiveOn(
      testId('bot-default'),
      [marta],
      device,
      inbound('D1', MARTA, { text: 'Deja de escribirme, por favor' }),
    );
    expect(stop.staged).toEqual([]);
    expect(marta.isStopped).toBe(true);
    await vi.waitFor(() =>
      expect(device.send).toHaveBeenCalledWith(HOST, MARTA, WHATSAPP_STOPPED_LINE, {
        id: 'D1',
        senderId: MARTA,
      }),
    );

    // Saying it again hears nothing more from the number.
    await receiveOn(
      testId('bot-default'),
      [marta],
      device,
      inbound('D1b', MARTA, { text: 'STOP' }),
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(device.send).toHaveBeenCalledTimes(1);

    // Written an hour ago and only now here: it may be from before the stop.
    const hourAgo = clock.now().subtract(Duration.hours(1)).toDate().toISOString();
    await receive(testId('bot-default'), [marta], inbound('D1c', MARTA, { sentAt: hourAgo }));
    expect(marta.isStopped).toBe(true);

    const back = await receive(
      testId('bot-default'),
      [marta],
      inbound('D2', MARTA, { text: 'hola otra vez' }),
    );
    expect(marta.isStopped).toBe(false);
    expect(back.map((event) => event.text)).toEqual(['hola otra vez']);
  });

  // What breaks this: the family group's bot left silent on a line that does
  // not mention the number; a person the owner allowed unanswered.
  it('wakes the chat’s bot on every message of an allowed group, and of an allowed person', async () => {
    const staged = await receive(
      testId('bot-default'),
      [grant(GROUP, 'group', testId('bot-family')), grant(MARTA, 'direct', null)],
      inbound('G1', GROUP),
      inbound('G2', GROUP, { mentions: [NUMBER], text: '@Juno dinner at 8?' }),
      inbound('D1', MARTA, { text: 'Hi Juno' }),
    );
    expect(staged.map((event) => [event.chatId, event.botId, event.text, event.chatKind])).toEqual([
      [GROUP, 'bot-family', 'message G1', 'group'],
      [GROUP, 'bot-family', '@Juno dinner at 8?', 'group'],
      [MARTA, 'bot-default', 'Hi Juno', 'direct'],
    ]);
    expect(staged[0]).toMatchObject({ senderId: MARTA, senderName: 'Marta', chatName: 'Family' });
  });

  // What breaks this: a contact's hour-old "are you open?" answered as if new.
  it('keeps a contact’s late message as context and wakes no one', async () => {
    const hourAgo = clock.now().subtract(Duration.hours(1)).toDate().toISOString();
    const staged = await receive(
      testId('bot-default'),
      [grant(MARTA, 'direct', null)],
      inbound('D1', MARTA, { text: 'are you open?', sentAt: hourAgo }),
    );
    expect(staged).toEqual([]);
  });

  // What breaks this: a message replayed after a lost ack lifting a stop the
  // person gave since; or a person who wrote again staying stopped because no
  // bot answered their chat yet.
  it('lets only a new message stop or resume a chat, whether or not a bot answers it', async () => {
    const stoppedMarta = () => {
      const marta = grant(MARTA, 'direct', null);
      marta.stop(NOW);
      return marta;
    };
    const decideOn = (
      marta: WhatsappChatGrantEntity,
      stored: string[],
      defaultBot: BotId | null,
    ) => {
      const messages = fakeMessages({ findStored: vi.fn(async () => new Set(stored)) });
      return answersOf(messages, [], fakeDevice(), [marta]).decide(
        owned(defaultBot),
        [receivedDraftOf(owned(defaultBot), inbound('D9', MARTA, { text: 'hi' }))],
        NOW,
      );
    };

    const replayed = stoppedMarta();
    await decideOn(replayed, [`${MARTA}/D9`], testId('bot-default'));
    expect(replayed.isStopped).toBe(true);

    const unanswered = stoppedMarta();
    await decideOn(unanswered, [], null);
    expect(unanswered.isStopped).toBe(false);
  });

  // What breaks this: "don't answer" in Settings still answering, or a chat
  // the owner never allowed reaching a bot.
  it('wakes no one in a chat with no bot and no default, or in a chat it does not allow', async () => {
    const silent = await receive(null, [grant(MARTA, 'direct', null)], inbound('D1', MARTA));
    expect(silent).toEqual([]);
    const stranger = await receive(
      testId('bot-default'),
      [],
      inbound('D1', '34655000000@s.whatsapp.net', { senderId: '34655000000@s.whatsapp.net' }),
    );
    expect(stranger).toEqual([]);
  });
});

describe('NotifyWhatsappOwnerCommandHandler', () => {
  const OWNER = '34600999888@s.whatsapp.net';

  // What breaks this: an urgent notice sent from a number this bot does not
  // answer the owner on, or never reaching the owner's own chat.
  it('sends the line to the owner’s own chat where this bot answers them, and nowhere else', async () => {
    const linked = account({ status: 'connected' });
    const named = linked.nameOwner(OWNER, NOW);
    linked.confirmOwner(named?.code ?? '', NOW);
    linked.answerAs(testId('bot-1'), NOW);
    const device = fakeDevice({
      send: vi.fn(async () => ({ kind: 'sent' as const, id: 'out', sentAt: NOW })),
    });
    const messages = fakeMessages();
    const accounts = fakeAccounts([linked]).repository;
    const handler = new NotifyWhatsappOwnerCommandHandler(
      accounts,
      new WhatsappAnsweringBotResolver(accounts, messages, fakeGrants()),
      new WhatsappReplyResolver(device, messages),
    );
    const notify = (botId: BotId) =>
      handler.execute(new NotifyWhatsappOwnerCommand({ scope: scopeOf(), botId, text: 'Down.' }));

    await expect(notify(testId('bot-1'))).resolves.toBe(1);
    expect(device.send).toHaveBeenCalledWith(HOST, OWNER, 'Down.', undefined);
    await expect(notify(testId('bot-2'))).resolves.toBe(0);
    expect(device.send).toHaveBeenCalledTimes(1);

    // Their number moved to another phone: nothing goes to whoever has it now.
    linked.ownerMoved([{ phone: OWNER, at: clock.now().add(Duration.seconds(1)).toDate() }]);
    await expect(notify(testId('bot-1'))).resolves.toBe(0);
    expect(device.send).toHaveBeenCalledTimes(1);
  });
});

describe('ReplyOnWhatsappCommandHandler', () => {
  const OWNER = '34600999888@s.whatsapp.net';
  const BOT = testId<BotId>('bot-1');

  function owned(status: 'connected' | 'logged_out' = 'connected') {
    const linked = account({ status: 'connected' });
    const named = linked.nameOwner(OWNER, NOW);
    linked.confirmOwner(named?.code ?? '', NOW);
    linked.answerAs(BOT, NOW);
    if (status !== 'connected') linked.report({ state: status }, NOW);
    return linked;
  }

  function reply(
    linked: WhatsappAccountEntity,
    overrides: Partial<WhatsappMessageRepositoryPort> = {},
    allowed: WhatsappChatGrantEntity[] = [],
  ) {
    const device = fakeDevice({
      send: vi.fn(async () => ({ kind: 'sent' as const, id: 'out', sentAt: NOW })),
    });
    const messages = fakeMessages({
      findById: vi.fn(async () =>
        Some(storedMessage({ externalId: '3EB0', chatId: OWNER, senderId: OWNER })),
      ),
      ...overrides,
    });
    const handler = new ReplyOnWhatsappCommandHandler(
      messages,
      new WhatsappAnsweringBotResolver(
        fakeAccounts([linked]).repository,
        messages,
        fakeGrants(allowed),
      ),
      new WhatsappReplyResolver(device, messages),
    );
    const run = (
      text: string,
      botId = BOT,
      chatId = OWNER,
      replyToRowId: string | null = '0b3e2a1c-9999-4c5d-8e6f-70819203b4c5',
    ) =>
      handler.execute(
        new ReplyOnWhatsappCommand({
          organizationId: ORG,
          accountId: linked.id,
          chatId,
          replyToRowId,
          text,
          botId,
        }),
      );
    return { device, messages, run };
  }

  // What breaks this: an unquoted answer, or every part of a long one quoting.
  it('quotes the owner’s message on the first part only, and records the parts as replies', async () => {
    const linked = owned();
    const { device, messages, run } = reply(linked);
    await expect(run(`${'a'.repeat(7_000)}\n\n${'b'.repeat(2_000)}`)).resolves.toBe(2);
    const calls = device.send.mock.calls;
    expect(messages.findById).toHaveBeenCalledWith(
      { organizationId: ORG, accountId: linked.id },
      '0b3e2a1c-9999-4c5d-8e6f-70819203b4c5',
    );
    expect(calls[0]?.[3]).toEqual({ id: '3EB0', senderId: OWNER });
    expect(calls[1]?.[3]).toBeUndefined();
    expect(messages.recordBotSend.mock.calls[0]?.[0]).toMatchObject({
      sentByBotId: BOT,
      isReply: true,
      quotedId: '3EB0',
    });
  });

  it('quotes nothing, and looks for no message, when it answers none', async () => {
    const { device, messages, run } = reply(owned());
    await expect(run('hello', BOT, OWNER, null)).resolves.toBe(1);
    expect(messages.findById).not.toHaveBeenCalled();
    expect(device.send.mock.calls[0]?.[3]).toBeUndefined();
  });

  // What breaks this: an answer delivered after the owner switched, re-defaulted or unlinked.
  it('sends nothing once the bot no longer answers the chat or the number is not connected', async () => {
    const switched = reply(owned(), { findSwitchedBot: vi.fn(async () => Some('bot-shop')) });
    await expect(switched.run('hello')).resolves.toBe(0);
    expect(switched.messages.findSwitchedBot).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: ORG }),
      OWNER,
    );
    expect(switched.device.send).not.toHaveBeenCalled();

    const shop = reply(owned(), { findSwitchedBot: vi.fn(async () => Some('bot-shop')) });
    await expect(shop.run('hello', testId('bot-shop'))).resolves.toBe(1);

    const offline = reply(owned('logged_out'));
    await expect(offline.run('hello')).resolves.toBe(0);
    expect(offline.device.send).not.toHaveBeenCalled();
  });

  // What breaks this: a bot answering in a chat no longer allowed, or in one
  // another bot answers; or a group's answer kept as a direct chat's.
  it('answers a chat the number allows with that chat’s bot, else the default, and nowhere else', async () => {
    const GROUP = '120363000000000001@g.us';
    const MARTA = '34600111333@s.whatsapp.net';
    const allowed = [grant(GROUP, 'group', testId('bot-family')), grant(MARTA, 'direct', null)];

    const family = reply(owned(), {}, allowed);
    await expect(family.run('Dinner at 8.', testId('bot-family'), GROUP)).resolves.toBe(1);
    expect(family.messages.recordBotSend.mock.calls[0]?.[0]).toMatchObject({
      chatId: GROUP,
      chatKind: 'group',
      chatName: 'Family',
    });
    await expect(family.run('Dinner at 8.', BOT, GROUP)).resolves.toBe(0);

    const marta = reply(owned(), {}, allowed);
    await expect(marta.run('Hi Marta', BOT, MARTA)).resolves.toBe(1);

    const stranger = reply(owned(), {}, allowed);
    await expect(stranger.run('Hi', BOT, '34699000000@s.whatsapp.net')).resolves.toBe(0);
    expect(stranger.device.send).not.toHaveBeenCalled();
  });

  // What breaks this: a voice reply skipping the checks a text reply has
  // (the chat still allowed, still this bot's), going as a note and as text,
  // or a note the host may have sent reported as not sent, so the words
  // would follow it.
  it('sends a voice reply as one note through the same checks, and says when it surely did not go', async () => {
    const GROUP = '120363000000000001@g.us';
    const allowed = [grant(GROUP, 'group', testId('bot-family'))];
    const audio = Buffer.from('ogg');
    const voiceReply = (outcome: Awaited<ReturnType<WhatsappDevicePort['sendVoice']>>) => {
      const linked = owned();
      const device = fakeDevice({ sendVoice: vi.fn(async () => outcome) });
      const messages = fakeMessages();
      const handler = new ReplyOnWhatsappCommandHandler(
        messages,
        new WhatsappAnsweringBotResolver(
          fakeAccounts([linked]).repository,
          messages,
          fakeGrants(allowed),
        ),
        new WhatsappReplyResolver(device, messages),
      );
      const run = (botId: BotId, chatId = GROUP) =>
        handler.execute(
          new ReplyOnWhatsappCommand({
            organizationId: ORG,
            accountId: linked.id,
            chatId,
            replyToRowId: null,
            text: 'Hi everyone.',
            botId,
            voice: { audio, seconds: 2 },
          }),
        );
      return { device, messages, run };
    };

    const heard = voiceReply({ kind: 'sent', id: '3EBV', sentAt: NOW });
    await expect(heard.run(testId('bot-family'))).resolves.toBe(1);
    expect(heard.device.sendVoice).toHaveBeenCalledWith(HOST, GROUP, audio, 2);
    expect(heard.device.send).not.toHaveBeenCalled();
    expect(heard.messages.recordBotSend.mock.calls[0]?.[0]).toMatchObject({
      chatId: GROUP,
      chatKind: 'group',
      media: 'audio',
      voiceSeconds: 2,
      transcript: 'Hi everyone.',
      sentByBotId: 'bot-family',
    });

    const notThisBots = voiceReply({ kind: 'sent', id: '3EBV', sentAt: NOW });
    await expect(notThisBots.run(BOT)).resolves.toBe(0);
    const notAllowed = voiceReply({ kind: 'sent', id: '3EBV', sentAt: NOW });
    await expect(notAllowed.run(testId('bot-family'), '120363000000000002@g.us')).resolves.toBe(0);
    expect(notThisBots.device.sendVoice).not.toHaveBeenCalled();
    expect(notAllowed.device.sendVoice).not.toHaveBeenCalled();

    const refused = voiceReply({ kind: 'failed', code: 'WA_007' });
    await expect(refused.run(testId('bot-family'))).resolves.toBe(0);
    expect(refused.messages.recordBotSend).not.toHaveBeenCalled();
    const unknown = voiceReply({ kind: 'timed_out' });
    await expect(unknown.run(testId('bot-family'))).resolves.toBe(1);
  });
});

describe('ReactOnWhatsappCommandHandler', () => {
  const OWNER = '34600999888@s.whatsapp.net';
  const GROUP = '120363000000000001@g.us';
  const BOT = testId<BotId>('bot-1');
  const ROW = '0b3e2a1c-9999-4c5d-8e6f-70819203b4c5';

  function owned() {
    const linked = account({ status: 'connected' });
    const named = linked.nameOwner(OWNER, NOW);
    linked.confirmOwner(named?.code ?? '', NOW);
    linked.answerAs(BOT, NOW);
    return linked;
  }

  function reactOn(
    linked: WhatsappAccountEntity,
    stored: { chatId: string; externalId: string; senderId: string } | null,
    allowed: WhatsappChatGrantEntity[] = [],
    react: WhatsappDevicePort['react'] = vi.fn(async () => ({
      kind: 'sent' as const,
      id: 'r1',
      sentAt: NOW,
    })),
  ) {
    const device = fakeDevice({ react });
    const messages = fakeMessages({
      findById: vi.fn(async () => (stored ? Some(storedMessage(stored)) : None)),
    });
    const handler = new ReactOnWhatsappCommandHandler(
      device,
      messages,
      new WhatsappAnsweringBotResolver(
        fakeAccounts([linked]).repository,
        messages,
        fakeGrants(allowed),
      ),
    );
    const run = (chatId: string, emoji = '👍', botId = BOT) =>
      handler.execute(
        new ReactOnWhatsappCommand({
          organizationId: ORG,
          accountId: linked.id,
          chatId,
          messageRowId: ROW,
          emoji,
          botId,
        }),
      );
    return { device, run };
  }

  // What breaks this: a reaction landing on the wrong message, or on a
  // contact's message as if the number wrote it (WhatsApp keys a reaction by
  // the message's id and its sender).
  it('reacts to the stored message by its WhatsApp id and sender, in a chat the bot answers', async () => {
    const MARTA = '34600111333@s.whatsapp.net';
    const { device, run } = reactOn(
      owned(),
      { chatId: GROUP, externalId: '3EB0', senderId: MARTA },
      [grant(GROUP, 'group', null)],
    );
    await expect(run(GROUP, '❤️')).resolves.toBe(true);
    expect(device.react).toHaveBeenCalledWith(
      expect.any(String),
      GROUP,
      { id: '3EB0', senderId: MARTA },
      '❤️',
    );
  });

  // What breaks this: a bot reacting as the owner in a chat it no longer
  // answers, or on a message of another chat named by its row.
  it('sends nothing for a chat the bot does not answer, or a message of another chat', async () => {
    const other = reactOn(owned(), { chatId: GROUP, externalId: '3EB0', senderId: OWNER });
    await expect(other.run(GROUP)).resolves.toBe(false);
    await expect(other.run(OWNER)).resolves.toBe(false);
    expect(other.device.react).not.toHaveBeenCalled();

    const notThisBot = reactOn(owned(), { chatId: OWNER, externalId: '3EB0', senderId: OWNER });
    await expect(notThisBot.run(OWNER, '👍', testId('bot-shop'))).resolves.toBe(false);
    expect(notThisBot.device.react).not.toHaveBeenCalled();
  });

  // What breaks this: a host too old to react (or offline) drawn as a reaction sent.
  it('answers false when the host did not send it', async () => {
    const old = reactOn(
      owned(),
      { chatId: OWNER, externalId: '3EB0', senderId: OWNER },
      [],
      vi.fn(async () => ({ kind: 'not_supported' as const })),
    );
    await expect(old.run(OWNER)).resolves.toBe(false);
  });
});

describe('UpdateWhatsappAccountCommandHandler', () => {
  // What breaks this: someone else's bot answering on the caller's number.
  it('chooses the caller’s own bot, and refuses one the bots module does not find for them with BOTS_001', async () => {
    const linked = account({ status: 'connected' });
    const accounts = fakeAccounts([linked]);
    const found = queryBusFake(vi.fn(async () => ({})));
    await new UpdateWhatsappAccountCommandHandler(accounts.repository, found, clock).execute(
      new UpdateWhatsappAccountCommand({
        scope: scopeOf(),
        accountId: linked.id,
        answeringBotId: testId('bot-1'),
      }),
    );
    expect(linked.answeringBotId).toBe('bot-1');
    expect(accounts.repository.saveAnswering).toHaveBeenCalledTimes(1);

    const notTheirs = queryBusFake(
      vi.fn(async () => {
        throw new AppError({ code: 'BOTS_001', message: 'Bot not found', httpStatus: 404 });
      }),
    );
    expect(
      await codeOf(
        new UpdateWhatsappAccountCommandHandler(accounts.repository, notTheirs, clock).execute(
          new UpdateWhatsappAccountCommand({
            scope: scopeOf(),
            accountId: linked.id,
            answeringBotId: testId('bot-2'),
          }),
        ),
      ),
    ).toBe('BOTS_001');
    expect(linked.answeringBotId).toBe('bot-1');
    expect(accounts.repository.saveAnswering).toHaveBeenCalledTimes(1);
  });
});
