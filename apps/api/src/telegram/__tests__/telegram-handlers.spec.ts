import {
  type BotId,
  type HostId,
  type OrganizationId,
  TELEGRAM_ACCOUNTS_MAX,
  type UserId,
} from '@oppenheimer/shared';
import { testId } from '../../__tests__/ids.spec-support';
import { NotifyTelegramOwnerCommand } from '../commands/notify-telegram-owner/notify-telegram-owner.command';
import { NotifyTelegramOwnerCommandHandler } from '../commands/notify-telegram-owner/notify-telegram-owner.command-handler';
import {
  TELEGRAM_LATE_LINE,
  TELEGRAM_LINKED_LINE,
  TELEGRAM_NEW_LINE,
  TELEGRAM_STOP_LINE,
  TELEGRAM_STRANGER_LINE,
  type TelegramInboundAction,
} from '../domain/telegram-inbound.policy';
import { telegramReplyResolverFake } from './telegram-collaborators.spec-support';
import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { AppError, Duration, FakeClock, Time } from '@oppenheimer/backend-core';
import { None, Some } from 'oxide.ts';
import { describe, expect, it, vi } from 'vitest';
import { hostAccessFake } from '../../hosts/__tests__/hosts-ports.spec-support';
import { TelegramAnswerResolver } from '../application/telegram-answer.resolver';
import type { TelegramDevicePort } from '../application/telegram-device.port';
import { TelegramHostAccountResolver } from '../application/telegram-host-account.resolver';
import { TelegramReplyResolver } from '../application/telegram-reply.resolver';
import { LinkTelegramCommand } from '../commands/link-telegram/link-telegram.command';
import { LinkTelegramCommandHandler } from '../commands/link-telegram/link-telegram.command-handler';
import { ReceiveTelegramMessagesCommand } from '../commands/receive-telegram-messages/receive-telegram-messages.command';
import { ReceiveTelegramMessagesCommandHandler } from '../commands/receive-telegram-messages/receive-telegram-messages.command-handler';
import { RecordTelegramStateCommand } from '../commands/record-telegram-state/record-telegram-state.command';
import { RecordTelegramStateCommandHandler } from '../commands/record-telegram-state/record-telegram-state.command-handler';
import { ReplyOnTelegramCommand } from '../commands/reply-on-telegram/reply-on-telegram.command';
import { ReplyOnTelegramCommandHandler } from '../commands/reply-on-telegram/reply-on-telegram.command-handler';
import { SendTelegramMessageCommand } from '../commands/send-telegram-message/send-telegram-message.command';
import { SendTelegramMessageCommandHandler } from '../commands/send-telegram-message/send-telegram-message.command-handler';
import type { TelegramAccountRepositoryPort } from '../database/telegram-account.repository.port';
import type { TelegramMessageRepositoryPort } from '../database/telegram-message.repository.port';
import { TelegramOwnerWroteDomainEvent } from '../domain/events/telegram-owner-wrote.domain-event';
import { TelegramAccountEntity } from '../domain/telegram-account.entity';
import type { TelegramMessage, TelegramMessageDraft } from '../domain/telegram-message.types';
import { receivedDraftOf } from '../domain/telegram-message-draft.factory';
import {
  telegramAccountRepositoryFake,
  telegramDeviceFake,
  telegramMessageRepositoryFake,
} from './telegram-ports.spec-support';

const NOW = new Date('2026-12-01T12:00:00.000Z');
const clock = new FakeClock(Time.fromDate(NOW));

/**
 * The rules the module's handlers hold: one Telegram bot per host, the token
 * handed to the host and nowhere else, a refused token shown on the account,
 * the account as the record of what a host may hold, every message
 * acknowledged once kept, and a bot's send only through a connected Telegram
 * bot under its day's share, with the host's refusals told in the module's
 * own words.
 */

const ORG = testId<OrganizationId>('0b3e2a1c-1111-4c5d-8e6f-70819203b4c5');
const USER = testId<UserId>('0b3e2a1c-2222-4c5d-8e6f-70819203b4c5');
const HOST = testId<HostId>('0b3e2a1c-3333-4c5d-8e6f-70819203b4c5');

function scopeOf(userId = USER, organizationId: OrganizationId | null = ORG): AccessScope {
  return { userId, organizationId, teamIds: [], grants: new Map(), bypass: false };
}

/** The accounts as rows in memory, owned the way the scoped repository owns them. */
function fakeAccounts(rows: TelegramAccountEntity[] = []) {
  const repository = telegramAccountRepositoryFake({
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
    findByIdForSystem: async (_organizationId, id) => {
      const row = rows.find((item) => item.id === id);
      return row ? Some(row) : None;
    },
    saveOwner: async () => true,
    saveAnswering: async () => {},
    saveOwnerLink: async () => {},
    insert: async (account, limit) => {
      if (rows.some((row) => row.hostId === account.hostId)) return 'taken';
      if (rows.length >= limit) return 'limit_reached';
      rows.push(account);
      return 'inserted';
    },
    save: async () => {},
    saveReconnect: async () => {},
    delete: async (account) => {
      rows.splice(rows.indexOf(account), 1);
    },
  });
  return { repository, rows };
}

function fakeDevice(overrides: Partial<TelegramDevicePort> = {}): TelegramDevicePort {
  return telegramDeviceFake({
    reach: vi.fn().mockReturnValue('online'),
    link: vi.fn().mockReturnValue({ sent: true, refused: Promise.resolve(null) }),
    unlink: vi.fn().mockReturnValue(true),
    ...overrides,
  });
}

function fakeMessages(
  overrides: Partial<TelegramMessageRepositoryPort> = {},
): TelegramMessageRepositoryPort {
  return telegramMessageRepositoryFake({
    insertMany: vi.fn(async (drafts: readonly TelegramMessageDraft[]) => [...drafts]),
    recordBotSend: vi.fn(async () => {}),
    pruneBefore: vi.fn(async () => 0),
    pruneBeyond: vi.fn(async () => 0),
    findChats: vi.fn(async () => []),
    findChat: vi.fn(async () => None),
    findInChat: vi.fn(async () => []),
    search: vi.fn(async () => []),
    claimBotSend: vi.fn(async () => ({ outcome: 'claimed' as const, claimId: 'claim-1' })),
    releaseBotSend: vi.fn(async () => {}),
    chatsWrittenInSince: vi.fn(async () => new Set<string>()),
    findByExternalIds: vi.fn(async () => []),
    ...overrides,
  });
}

/** The real decisions over fakes, with the lines it would send recorded, not sent. */
function fakeAnswers(
  accounts = fakeAccounts().repository,
  messages = fakeMessages(),
): TelegramAnswerResolver {
  const answers = new TelegramAnswerResolver(
    accounts,
    messages,
    telegramReplyResolverFake({
      send: vi.fn(async () => 1),
    }),
  );
  vi.spyOn(answers, 'answer').mockResolvedValue(undefined);
  return answers;
}

const hosts = hostAccessFake({ assertUsable: async () => ({ probedTools: null }) });

const inbound = {
  key: '123456789/42',
  id: '42',
  chatId: '123456789',
  chatKind: 'direct' as const,
  senderId: '123456789',
  senderName: 'Marta',
  senderUsername: 'martav',
  text: 'Is the build green?',
  sentAt: NOW.toISOString(),
};

const TOKEN = '7012345678:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsaw';

function account(props: { userId?: UserId; status?: 'connected' | 'revoked' } = {}) {
  const linked = TelegramAccountEntity.link({
    organizationId: ORG,
    userId: props.userId ?? USER,
    hostId: HOST,
    label: 'Shop',
  });
  if (props.status) {
    linked.report({ state: props.status, botId: '7012345678', username: 'shop_helper_bot' }, NOW);
  }
  return linked;
}

const linkHandler = (device: TelegramDevicePort, accounts: TelegramAccountRepositoryPort) =>
  new LinkTelegramCommandHandler(
    hosts,
    device,
    accounts,
    new TelegramHostAccountResolver(accounts, clock),
    clock,
  );

const link = (scope = scopeOf()) =>
  new LinkTelegramCommand({ scope, hostId: HOST, token: TOKEN, label: 'Shop' });

async function codeOf(promise: Promise<unknown>): Promise<string | undefined> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof AppError) return error.code;
    throw error;
  }
  return undefined;
}

describe('LinkTelegramCommandHandler', () => {
  it('connects a new Telegram bot on the host and hands the runner its token', async () => {
    const accounts = fakeAccounts();
    const device = fakeDevice();
    const handler = linkHandler(device, accounts.repository);

    const id = await handler.execute(link());

    expect(accounts.rows).toHaveLength(1);
    expect(accounts.rows[0]).toMatchObject({ id, status: 'connecting', label: 'Shop' });
    expect(device.link).toHaveBeenCalledWith(HOST, TOKEN);
    // Written once: a bot just added is not then connected again.
    expect(accounts.repository.saveReconnect).not.toHaveBeenCalled();
    // The token is the host's: nothing the control plane keeps carries it.
    expect(JSON.stringify(vi.mocked(accounts.repository.insert).mock.calls)).not.toContain(
      TOKEN.split(':')[1],
    );
  });

  it('hands the caller’s revoked bot a new token, keeping its row', async () => {
    const revoked = fakeAccounts([account({ status: 'revoked' })]);
    const device = fakeDevice();
    await linkHandler(device, revoked.repository).execute(link());
    expect(revoked.rows).toHaveLength(1);
    expect(revoked.rows[0]?.status).toBe('connecting');
    expect(device.link).toHaveBeenCalledTimes(1);
  });

  it('connects the account a host already has again, dated now', async () => {
    const held = account();
    await linkHandler(fakeDevice(), fakeAccounts([held]).repository).execute(link());
    expect(held).toMatchObject({ status: 'connecting', updatedAt: NOW });
  });

  it('marks the account revoked when the host refuses the token', async () => {
    const accounts = fakeAccounts();
    let refuse: (value: { code: string } | null) => void = () => {};
    const device = fakeDevice({
      link: vi.fn().mockReturnValue({
        sent: true,
        refused: new Promise((resolve) => {
          refuse = resolve;
        }),
      }),
    });
    await linkHandler(device, accounts.repository).execute(link());
    expect(accounts.rows[0]?.status).toBe('connecting');

    refuse({ code: 'TG_001' });
    await vi.waitFor(() => expect(accounts.rows[0]?.status).toBe('revoked'));
    expect(accounts.rows[0]?.statusReason).toBe('Telegram refused that token');
    expect(accounts.rows[0]?.updatedAt).toEqual(NOW);
  });

  it('keeps a connected bot connected when the host refuses its replacement token', async () => {
    const connected = fakeAccounts([account({ status: 'connected' })]);
    let refuse: (value: { code: string } | null) => void = () => {};
    const device = fakeDevice({
      link: vi.fn().mockReturnValue({
        sent: true,
        refused: new Promise((resolve) => {
          refuse = resolve;
        }),
      }),
    });
    await linkHandler(device, connected.repository).execute(link());

    refuse({ code: 'TG_001' });
    await vi.waitFor(() => expect(connected.rows[0]?.status).toBe('connected'));
    expect(connected.rows[0]?.statusReason).toContain('Telegram refused that token');
  });

  it('names the host, never the token or what the fault quotes, when a refusal cannot be recorded', async () => {
    const refused = Object.assign(new Error('bad value: "payroll for Ana"'), {
      code: '22P02',
      severity: 'ERROR',
    });
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const accounts = fakeAccounts();
    const device = fakeDevice({
      link: vi.fn().mockReturnValue({ sent: true, refused: Promise.reject(refused) }),
    });
    await linkHandler(device, accounts.repository).execute(link());
    await vi.waitFor(() =>
      expect(warn.mock.calls).toStrictEqual([
        [
          {
            message: 'a refused Telegram token could not be recorded',
            hostId: HOST,
            error: 'database error 22P02',
          },
        ],
      ]),
    );
    warn.mockRestore();
  });

  // What breaks this: the second of two first connects on a host answering with
  // the database's refusal instead of what a connect right after the first gets.
  it('answers the later of two first connects at once as one that came after', async () => {
    const connectBoth = (accounts: ReturnType<typeof fakeAccounts>, users: [string, string]) =>
      Promise.allSettled(
        users.map((user) =>
          linkHandler(fakeDevice(), accounts.repository).execute(link(scopeOf(testId(user)))),
        ),
      );

    const own = fakeAccounts();
    const twice = await connectBoth(own, [USER, USER]);
    expect(own.repository.insert).toHaveBeenCalledTimes(2);
    const id = own.rows[0]?.id;
    expect(twice).toEqual([
      { status: 'fulfilled', value: id },
      { status: 'fulfilled', value: id },
    ]);

    const shared = fakeAccounts();
    const [, late] = await connectBoth(shared, [USER, 'someone-else']);
    expect(shared.repository.insert).toHaveBeenCalledTimes(2);
    expect(late).toMatchObject({ status: 'rejected', reason: { code: 'TELEGRAM_006' } });
  });

  // What breaks this: a fourth bot connected, or a full person kept from giving
  // the bot they already have a new token.
  it('refuses one more bot than a person may connect, handing the host no token', async () => {
    const full = fakeAccounts(
      Array.from({ length: TELEGRAM_ACCOUNTS_MAX }, (_, n) =>
        TelegramAccountEntity.link({
          organizationId: ORG,
          userId: USER,
          hostId: testId(`host-${n}`),
          label: 'Shop',
        }),
      ),
    );
    const device = fakeDevice();
    expect(await codeOf(linkHandler(device, full.repository).execute(link()))).toBe('TELEGRAM_003');
    expect(device.link).not.toHaveBeenCalled();
    expect(full.rows).toHaveLength(TELEGRAM_ACCOUNTS_MAX);
  });

  it('refuses a host holding someone else’s bot, an offline host and an older runner', async () => {
    const taken = fakeAccounts([account({ userId: testId('someone-else') })]);
    expect(await codeOf(linkHandler(fakeDevice(), taken.repository).execute(link()))).toBe(
      'TELEGRAM_006',
    );

    const offline = fakeDevice({ reach: vi.fn().mockReturnValue('offline') });
    expect(await codeOf(linkHandler(offline, fakeAccounts().repository).execute(link()))).toBe(
      'TELEGRAM_004',
    );

    const older = fakeDevice({ reach: vi.fn().mockReturnValue('unsupported') });
    expect(await codeOf(linkHandler(older, fakeAccounts().repository).execute(link()))).toBe(
      'TELEGRAM_005',
    );
  });
});

describe('RecordTelegramStateCommandHandler', () => {
  it('keeps the host’s report on the Telegram bot connected there', async () => {
    const accounts = fakeAccounts([account()]);
    const handler = new RecordTelegramStateCommandHandler(accounts.repository, fakeDevice(), clock);
    await handler.execute(
      new RecordTelegramStateCommand({
        hostId: HOST,
        report: {
          type: 'telegram.state',
          state: 'connected',
          botId: '7012345678',
          username: 'shop_helper_bot',
        },
      }),
    );
    expect(accounts.rows[0]).toMatchObject({
      status: 'connected',
      username: 'shop_helper_bot',
      updatedAt: NOW,
    });
    expect(accounts.repository.save).toHaveBeenCalled();
  });

  it('unlinks a bot the host holds that nobody connects any more', async () => {
    const device = fakeDevice();
    const handler = new RecordTelegramStateCommandHandler(fakeAccounts().repository, device, clock);
    await handler.execute(
      new RecordTelegramStateCommand({
        hostId: HOST,
        report: { type: 'telegram.state', state: 'connected' },
      }),
    );
    await handler.execute(
      new RecordTelegramStateCommand({
        hostId: HOST,
        report: { type: 'telegram.state', state: 'unlinked' },
      }),
    );
    expect(device.unlink).toHaveBeenCalledTimes(1);
  });
});

describe('ReceiveTelegramMessagesCommandHandler', () => {
  it('keeps the messages for the Telegram bot on the host, prunes old ones, and acks every key', async () => {
    const messages = fakeMessages();
    const linked = account();
    const handler = new ReceiveTelegramMessagesCommandHandler(
      fakeAccounts([linked]).repository,
      messages,
      fakeAnswers(),
      clock,
    );

    const keys = await handler.execute(
      new ReceiveTelegramMessagesCommand({ hostId: HOST, messages: [inbound] }),
    );

    expect(keys).toEqual([inbound.key]);
    expect(vi.mocked(messages.insertMany).mock.calls[0]?.[0]).toEqual([
      expect.objectContaining({
        accountId: linked.id,
        externalId: '42',
        senderUsername: 'martav',
        fromBot: false,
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

  // What breaks this: a stranger's message waking the bot, or the owner's not
  // reaching it; the wake is owed only by the message that was stored.
  it('owes a wake for the owner’s message to the bot that answers, and none for a stranger’s', async () => {
    const messages = fakeMessages();
    const linked = account({ status: 'connected' });
    linked.answerAs(testId('0b3e2a1c-4444-4c5d-8e6f-70819203b4c5'), NOW);
    const { code } = linked.openOwnerLink(NOW);
    linked.claimOwner(code, '123456789', NOW);
    const stranger = { ...inbound, key: '555/43', id: '43', chatId: '555', senderId: '555' };
    const handler = new ReceiveTelegramMessagesCommandHandler(
      fakeAccounts([linked]).repository,
      messages,
      fakeAnswers(),
      clock,
    );

    await handler.execute(
      new ReceiveTelegramMessagesCommand({ hostId: HOST, messages: [inbound, stranger] }),
    );

    const [drafts, owed] = vi.mocked(messages.insertMany).mock.calls[0] ?? [];
    expect(owed?.ownerTelegramId).toBe('123456789');
    const events = (drafts ?? []).map((draft) => owed?.eventFor(draft)?.('7') ?? null);
    expect(events[0]).toBeInstanceOf(TelegramOwnerWroteDomainEvent);
    expect(events[0]).toMatchObject({
      aggregateId: linked.id,
      userId: USER,
      answeringBotId: '0b3e2a1c-4444-4c5d-8e6f-70819203b4c5',
      chatId: '123456789',
      messageId: '42',
      conversationStartsAt: '7',
      command: 'message',
      text: 'Is the build green?',
    });
    expect(events[1]).toBeNull();
  });

  // What breaks this: a host that comes back after an hour offline replays the
  // owner's old messages, and the bot acts on each as if it were said now.
  it('keeps the owner’s late messages as context and answers the newest once, waking nothing', async () => {
    const messages = fakeMessages();
    const linked = account({ status: 'connected' });
    linked.answerAs(testId('0b3e2a1c-4444-4c5d-8e6f-70819203b4c5'), NOW);
    const { code } = linked.openOwnerLink(NOW);
    linked.claimOwner(code, '123456789', NOW);
    const send = vi.fn(async () => 1);
    const answers = new TelegramAnswerResolver(
      fakeAccounts([linked]).repository,
      messages,
      telegramReplyResolverFake({
        send,
      }),
    );
    const handler = new ReceiveTelegramMessagesCommandHandler(
      fakeAccounts([linked]).repository,
      messages,
      answers,
      clock,
    );
    const hourAgo = clock.now().subtract(Duration.hours(1)).toDate().toISOString();
    const first = { ...inbound, key: '123456789/40', id: '40', sentAt: hourAgo, text: 'deploy it' };
    const second = { ...inbound, key: '123456789/41', id: '41', sentAt: hourAgo, text: 'now' };

    await handler.execute(
      new ReceiveTelegramMessagesCommand({ hostId: HOST, messages: [first, second] }),
    );
    await vi.waitFor(() => expect(send).toHaveBeenCalledTimes(1));

    const [drafts, owed] = vi.mocked(messages.insertMany).mock.calls[0] ?? [];
    expect((drafts ?? []).map((draft) => owed?.eventFor(draft)?.('0') ?? null)).toEqual([
      null,
      null,
    ]);
    expect(send).toHaveBeenCalledWith(
      linked,
      expect.objectContaining({ replyToId: '41' }),
      TELEGRAM_LATE_LINE,
      null,
    );
  });

  // What breaks this: the owner's reply to an older bubble reaching the bot as
  // a bare line it reads as a correction of the request in flight, or quoting
  // a message of another chat.
  it('carries the words of the message the owner’s reply quotes, from the batch or the chat’s store', async () => {
    const chatId = '123456789';
    const stored: TelegramMessage = {
      ...receivedDraftOf(account(), { ...inbound, id: '40' }),
      id: 'message-40',
    };
    const messages = fakeMessages({
      findByExternalIds: vi.fn(async () => [
        { ...stored, text: 'CI is red on main: 2 tests fail.' },
      ]),
    });
    const linked = account({ status: 'connected' });
    linked.answerAs(testId('0b3e2a1c-4444-4c5d-8e6f-70819203b4c5'), NOW);
    const { code } = linked.openOwnerLink(NOW);
    linked.claimOwner(code, '123456789', NOW);
    const quoting = { ...inbound, text: 'Which tests?', replyToId: '40' };
    const lost = { ...inbound, key: '123456789/44', id: '44', text: 'And now?', replyToId: '9' };
    const sameBatch = {
      ...inbound,
      key: '123456789/45',
      id: '45',
      text: 'Is it flaky?',
      replyToId: '44',
    };
    // A command that quotes, and a message that quotes nothing, ask for no words.
    const command = {
      ...inbound,
      key: '123456789/46',
      id: '46',
      text: '/new',
      replyToId: '41',
    };
    const plain = { ...inbound, key: '123456789/47', id: '47', text: 'Thanks' };
    await new ReceiveTelegramMessagesCommandHandler(
      fakeAccounts([linked]).repository,
      messages,
      fakeAnswers(fakeAccounts([linked]).repository, messages),
      clock,
    ).execute(
      new ReceiveTelegramMessagesCommand({
        hostId: HOST,
        messages: [quoting, lost, sameBatch, command, plain],
      }),
    );

    const [drafts, owed] = vi.mocked(messages.insertMany).mock.calls[0] ?? [];
    const events = (drafts ?? []).map((draft) => owed?.eventFor(draft)?.('0') ?? null);
    expect(
      events.map((event) =>
        event instanceof TelegramOwnerWroteDomainEvent ? [event.text, event.repliesTo] : event,
      ),
    ).toEqual([
      ['Which tests?', 'CI is red on main: 2 tests fail.'],
      ['And now?', null],
      ['Is it flaky?', 'And now?'],
      ['', null],
      ['Thanks', null],
    ]);
    // Asked once for them all, and not for the one that came in the batch.
    expect(messages.findByExternalIds).toHaveBeenCalledExactlyOnceWith(
      { organizationId: ORG, accountId: linked.id },
      [
        { chatId, externalId: '40' },
        { chatId, externalId: '9' },
      ],
    );
  });

  // What breaks this: the owner's first message, sent with the /start that
  // linked them in one batch, read as a stranger's and never answered.
  it('claims a start link before reading the messages after it in the same batch', async () => {
    const messages = fakeMessages();
    const linked = account({ status: 'connected' });
    linked.answerAs(testId('0b3e2a1c-4444-4c5d-8e6f-70819203b4c5'), NOW);
    const { code } = linked.openOwnerLink(NOW);
    const { repository } = fakeAccounts([linked]);
    const handler = new ReceiveTelegramMessagesCommandHandler(
      repository,
      messages,
      fakeAnswers(repository, messages),
      clock,
    );
    const start = { ...inbound, key: '123456789/41', id: '41', text: `/start ${code}` };

    await handler.execute(
      new ReceiveTelegramMessagesCommand({ hostId: HOST, messages: [start, inbound] }),
    );

    expect(linked.isOwner('123456789')).toBe(true);
    const [drafts, owed] = vi.mocked(messages.insertMany).mock.calls[0] ?? [];
    const events = (drafts ?? []).map((draft) => owed?.eventFor(draft)?.('0') ?? null);
    expect(events[0]).toBeNull();
    expect(events[1]).toMatchObject({ messageId: '42', command: 'message' });
  });

  it('acks and drops messages for a host with no connected Telegram bot', async () => {
    const messages = fakeMessages();
    const handler = new ReceiveTelegramMessagesCommandHandler(
      fakeAccounts().repository,
      messages,
      fakeAnswers(),
      clock,
    );
    await expect(
      handler.execute(new ReceiveTelegramMessagesCommand({ hostId: HOST, messages: [inbound] })),
    ).resolves.toEqual([inbound.key]);
    expect(messages.insertMany).not.toHaveBeenCalled();
  });
});

describe('the fixed lines a batch is owed', () => {
  const NOW = new Date('2026-04-01T09:00:00.000Z');
  const from = (chatId: string, id: string) =>
    receivedDraftOf(account(), {
      ...inbound,
      key: `${chatId}/${id}`,
      id,
      chatId,
      senderId: chatId,
    });

  function answering(send: TelegramReplyResolver['send'], written: string[] = []) {
    const messages = fakeMessages({ chatsWrittenInSince: vi.fn(async () => new Set(written)) });
    const answers = new TelegramAnswerResolver(
      fakeAccounts().repository,
      messages,
      telegramReplyResolverFake({ send }),
    );
    return { answers, messages };
  }

  // What breaks this: an owner who linked met with silence, or a spent code making one.
  it('answers a start link that records its sender, and takes a spent one for a stranger’s', async () => {
    const linked = account({ status: 'connected' });
    const { code } = linked.openOwnerLink(NOW);
    const answers = new TelegramAnswerResolver(
      fakeAccounts([linked]).repository,
      fakeMessages(),
      telegramReplyResolverFake({}),
    );
    const start = (chatId: string) => ({ ...from(chatId, '1'), text: `/start ${code}` });

    const actions = await answers.decide(linked, [start('555'), start('666')], NOW);

    expect([...actions.values()]).toEqual([
      { kind: 'reply', text: TELEGRAM_LINKED_LINE },
      { kind: 'stranger' },
    ]);
  });

  // What breaks this: a stranger told once per message instead of once a day, or
  // one stranger's line silencing another's.
  it('tells each stranger once, and not one it wrote to in the last day', async () => {
    const send = vi.fn(async () => 1);
    const { answers, messages } = answering(send, ['777']);
    const linked = account({ status: 'connected' });
    const batch = [from('555', '1'), from('555', '2'), from('666', '3'), from('777', '4')];

    await answers.answer(linked, batch, () => ({ kind: 'stranger' }), NOW);

    expect(messages.chatsWrittenInSince).toHaveBeenCalledExactlyOnceWith(
      { organizationId: ORG, accountId: linked.id },
      ['555', '666', '777'],
      new Date('2026-03-31T09:00:00.000Z'),
    );
    expect(send.mock.calls).toEqual(
      ['555', '666'].map((chatId) => [
        linked,
        { chatId, chatName: null, replyToId: null },
        TELEGRAM_STRANGER_LINE,
        null,
      ]),
    );
  });

  // What breaks this: the owner's command, or a used link, met with silence, or
  // answered with the other command's line.
  it('answers a reply and the owner’s commands under the message that asked', async () => {
    const send = vi.fn<TelegramReplyResolver['send']>(async () => 1);
    const { answers, messages } = answering(send);
    const owed = new Map<string, TelegramInboundAction>([
      ['1', { kind: 'reply', text: 'Linked.' }],
      ['2', { kind: 'owner', command: 'new', text: '' }],
      ['3', { kind: 'owner', command: 'stop', text: '' }],
      ['4', { kind: 'owner', command: 'message', text: '' }],
    ]);
    const batch = [...owed.keys()].map((id) => from('555', id));

    await answers.answer(
      account(),
      batch,
      (draft) => owed.get(draft.externalId) ?? { kind: 'stranger' },
      NOW,
    );

    const linesSent = send.mock.calls.map(([, target, text]) => [target.replyToId, text]);
    expect(linesSent).toEqual([
      ['1', 'Linked.'],
      ['2', TELEGRAM_NEW_LINE],
      ['3', TELEGRAM_STOP_LINE],
    ]);
    // No stranger wrote, so no chat is looked up as one.
    expect(messages.chatsWrittenInSince).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      [],
      expect.any(Date),
    );
  });

  // What breaks this: a line the host did not send counted as said, so the
  // stranger's next message is met with silence.
  it('tries again on the stranger’s next message when the host did not send the line', async () => {
    const send = vi.fn(async () => 0);
    const { answers } = answering(send);

    await answers.answer(
      account(),
      [from('555', '1'), from('555', '2')],
      () => ({ kind: 'stranger' }),
      NOW,
    );

    expect(send).toHaveBeenCalledTimes(2);
  });
});

describe('NotifyTelegramOwnerCommandHandler', () => {
  // What breaks this: an urgent notice sent through a Telegram bot another of
  // the owner's bots answers on, or to anyone but the recorded owner.
  it('sends the line to the owner’s chat with the Telegram bot this bot answers on', async () => {
    const linked = account({ status: 'connected' });
    linked.answerAs(testId('bot-1'), NOW);
    const { code } = linked.openOwnerLink(NOW);
    linked.claimOwner(code, '123456789', NOW);
    const send = vi.fn(async () => 1);
    const handler = new NotifyTelegramOwnerCommandHandler(
      fakeAccounts([linked]).repository,
      telegramReplyResolverFake({
        send,
      }),
    );
    const notify = (botId: BotId) =>
      handler.execute(new NotifyTelegramOwnerCommand({ scope: scopeOf(), botId, text: 'Down.' }));

    await expect(notify(testId('bot-1'))).resolves.toBe(1);
    expect(send).toHaveBeenCalledWith(
      linked,
      { chatId: '123456789', chatName: null, replyToId: null },
      'Down.',
      'bot-1',
    );
    await expect(notify(testId('bot-2'))).resolves.toBe(0);
    expect(send).toHaveBeenCalledTimes(1);
  });
});

describe('SendTelegramMessageCommandHandler', () => {
  const chat = {
    chatId: '123456789',
    chatKind: 'direct' as const,
    chatName: 'Marta',
  };
  const command = (accountId: string) =>
    new SendTelegramMessageCommand({
      scope: scopeOf(),
      accountId,
      chat,
      text: 'Green since 10:12.',
      replyToId: '42',
      botId: testId('bot-1'),
    });

  // What breaks this: a bot nudging a chat again and again while nobody answers.
  it('refuses to write first into a chat whose last three messages are the bot’s own', async () => {
    const linked = account({ status: 'connected' });
    const own = { fromBot: true } as TelegramMessage;
    const device = fakeDevice();
    const silent = fakeMessages({ findInChat: vi.fn(async () => [own, own, own]) });
    expect(
      await codeOf(
        new SendTelegramMessageCommandHandler(
          fakeAccounts([linked]).repository,
          silent,
          device,
          clock,
        ).execute(command(linked.id)),
      ),
    ).toBe('TELEGRAM_011');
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
      new SendTelegramMessageCommandHandler(
        fakeAccounts([linked]).repository,
        messages,
        fakeDevice({ send: vi.fn(async () => outcome) }),
        clock,
      ).execute(command(linked.id)),
    );
    expect(ending).toMatch(/^TELEGRAM_/);
    expect(vi.mocked(messages.releaseBotSend).mock.calls.map(([, claimId]) => claimId)).toEqual(
      givenBack ? ['claim-1'] : [],
    );
  });

  it('sends through a connected Telegram bot and keeps the message as the bot’s', async () => {
    const linked = account({ status: 'connected' });
    const messages = fakeMessages();
    const device = fakeDevice({
      send: vi.fn(async () => ({ kind: 'sent' as const, id: '43', sentAt: NOW })),
    });
    const handler = new SendTelegramMessageCommandHandler(
      fakeAccounts([linked]).repository,
      messages,
      device,
      clock,
    );

    await expect(handler.execute(command(linked.id))).resolves.toBe('43');
    expect(device.send).toHaveBeenCalledWith(HOST, chat.chatId, 'Green since 10:12.', '42');
    expect(vi.mocked(messages.recordBotSend).mock.calls[0]?.[1]).toBe('claim-1');
    expect(vi.mocked(messages.recordBotSend).mock.calls[0]?.[0]).toMatchObject({
      externalId: '43',
      fromBot: true,
      replyToId: '42',
      sentByBotId: 'bot-1',
    });
  });

  it('refuses a Telegram bot that is not connected, past the day’s share, and the host saying it is not polling', async () => {
    const revoked = account({ status: 'revoked' });
    const device = fakeDevice();
    expect(
      await codeOf(
        new SendTelegramMessageCommandHandler(
          fakeAccounts([revoked]).repository,
          fakeMessages(),
          device,
          clock,
        ).execute(command(revoked.id)),
      ),
    ).toBe('TELEGRAM_007');

    const busy = account({ status: 'connected' });
    const full = fakeMessages({
      claimBotSend: vi.fn(async () => ({ outcome: 'over_cap' as const, sentInWindow: 200 })),
    });
    expect(
      await codeOf(
        new SendTelegramMessageCommandHandler(
          fakeAccounts([busy]).repository,
          full,
          device,
          clock,
        ).execute(command(busy.id)),
      ),
    ).toBe('TELEGRAM_009');
    expect(device.send).not.toHaveBeenCalled();

    const budget = fakeDevice({
      send: vi.fn(async () => ({ kind: 'failed' as const, code: 'TG_003' })),
    });
    expect(
      await codeOf(
        new SendTelegramMessageCommandHandler(
          fakeAccounts([busy]).repository,
          fakeMessages(),
          budget,
          clock,
        ).execute(command(busy.id)),
      ),
    ).toBe('TELEGRAM_007');
  });

  it('treats someone else’s Telegram bot as not connected', async () => {
    const theirs = account({ userId: testId('someone-else'), status: 'connected' });
    expect(
      await codeOf(
        new SendTelegramMessageCommandHandler(
          fakeAccounts([theirs]).repository,
          fakeMessages(),
          fakeDevice(),
          clock,
        ).execute(command(theirs.id)),
      ),
    ).toBe('TELEGRAM_001');
  });
});

describe('ReplyOnTelegramCommandHandler', () => {
  const BOT = testId<BotId>('0b3e2a1c-4444-4c5d-8e6f-70819203b4c5');
  const OTHER_BOT = testId<BotId>('0b3e2a1c-5555-4c5d-8e6f-70819203b4c5');
  // Three paragraphs of 3,000 characters: one Telegram message cannot hold two.
  const long = ['a', 'b', 'c'].map((letter) => letter.repeat(3_000)).join('\n\n');

  function answering(botId: BotId | null = BOT, status: 'connected' | 'revoked' = 'connected') {
    const linked = account({ status });
    linked.answerAs(botId, NOW);
    return linked;
  }

  function sentInOrder() {
    let next = 100;
    return vi.fn(async () => ({ kind: 'sent' as const, id: String(next++), sentAt: NOW }));
  }

  function handlerFor(rows: TelegramAccountEntity[], device: TelegramDevicePort) {
    const messages = fakeMessages();
    const handler = new ReplyOnTelegramCommandHandler(
      fakeAccounts(rows).repository,
      new TelegramReplyResolver(device, messages),
    );
    return { handler, messages };
  }

  const reply = (accountId: string, botId = BOT, text = long) =>
    new ReplyOnTelegramCommand({
      organizationId: ORG,
      accountId,
      chatId: '123456789',
      replyToId: '42',
      text,
      botId,
    });

  // Breaks if every part is threaded (or none), if a long answer goes as one
  // oversized message the host refuses, or if parts lose sentByBotId and the
  // console shows them as the person's.
  it('sends a long answer as several messages in order, only the first threaded under the owner’s message, each kept once as the bot’s', async () => {
    const linked = answering();
    const device = fakeDevice({ send: sentInOrder() });
    const { handler, messages } = handlerFor([linked], device);

    await expect(handler.execute(reply(linked.id))).resolves.toBe(3);

    expect(vi.mocked(device.send).mock.calls).toEqual([
      [HOST, '123456789', 'a'.repeat(3_000), '42'],
      [HOST, '123456789', 'b'.repeat(3_000), undefined],
      [HOST, '123456789', 'c'.repeat(3_000), undefined],
    ]);
    const recorded = vi.mocked(messages.recordBotSend).mock.calls.map(([draft]) => draft);
    expect(recorded).toHaveLength(3);
    expect(recorded.map((draft) => [draft.externalId, draft.replyToId, draft.sentByBotId])).toEqual(
      [
        ['100', '42', BOT],
        ['101', null, BOT],
        ['102', null, BOT],
      ],
    );
    expect(recorded.every((draft) => draft.fromBot && draft.text.length <= 4_096)).toBe(true);
  });

  // Breaks if a refused part is skipped and the rest go out of order.
  it('stops at the part the host refuses, sending nothing after it', async () => {
    const linked = answering();
    const send = vi
      .fn()
      .mockResolvedValueOnce({ kind: 'sent', id: '100', sentAt: NOW })
      .mockResolvedValueOnce({ kind: 'failed', code: 'TG_004' })
      .mockResolvedValue({ kind: 'sent', id: '102', sentAt: NOW });
    const device = fakeDevice({ send });
    const { handler, messages } = handlerFor([linked], device);

    await expect(handler.execute(reply(linked.id))).resolves.toBe(1);
    expect(send).toHaveBeenCalledTimes(2);
    expect(messages.recordBotSend).toHaveBeenCalledTimes(1);
  });

  // Breaks if an answer from a bot the owner just unbound or rebound still
  // reaches Telegram, or a reply goes to a disconnected or deleted account.
  it('sends nothing once the Telegram bot answers as another bot or none, is disconnected, or is gone', async () => {
    const rebound = answering(OTHER_BOT);
    const unbound = answering(null);
    const disconnected = answering(BOT, 'revoked');
    const device = fakeDevice({ send: sentInOrder() });
    const { handler, messages } = handlerFor([rebound, unbound, disconnected], device);

    for (const id of [
      rebound.id,
      unbound.id,
      disconnected.id,
      '0b3e2a1c-6666-4c5d-8e6f-70819203b4c5',
    ]) {
      await expect(handler.execute(reply(id, BOT, 'Green since 10:12.'))).resolves.toBe(0);
    }
    expect(device.send).not.toHaveBeenCalled();
    expect(messages.recordBotSend).not.toHaveBeenCalled();
  });
});
