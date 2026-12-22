import { telegramAnswerResolverFake } from './telegram-collaborators.spec-support';
import {
  telegramAccountRepositoryFake,
  telegramMessageRepositoryFake,
} from './telegram-ports.spec-support';
import 'reflect-metadata';
import type { AccessScope } from '@oppenheimer/backend-authz';
import { AppError } from '@oppenheimer/backend-core';
import { TELEGRAM_RETENTION_DAYS, TELEGRAM_SENDS_PER_DAY } from '@oppenheimer/shared';
import { None, Some } from 'oxide.ts';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TelegramAnswerResolver } from '../application/telegram-answer.resolver';
import type { TelegramDevicePort } from '../application/telegram-device.port';
import { ReceiveTelegramMessagesCommand } from '../commands/receive-telegram-messages/receive-telegram-messages.command';
import { ReceiveTelegramMessagesCommandHandler } from '../commands/receive-telegram-messages/receive-telegram-messages.command-handler';
import { SendTelegramMessageCommand } from '../commands/send-telegram-message/send-telegram-message.command';
import { SendTelegramMessageCommandHandler } from '../commands/send-telegram-message/send-telegram-message.command-handler';
import type { TelegramAccountRepositoryPort } from '../database/telegram-account.repository.port';
import type { TelegramMessageRepositoryPort } from '../database/telegram-message.repository.port';
import { TelegramAccountEntity } from '../domain/telegram-account.entity';
import { TelegramMessageMapper } from '../telegram-message.mapper';

/**
 * The two elapsed windows the Telegram handlers draw from the clock: a bot's
 * sends are counted over the last 24 elapsed hours, and intake prunes what is
 * older than `TELEGRAM_RETENTION_DAYS` × 24 elapsed hours. The clock is frozen
 * on a DST change and the process put in that zone, where a calendar-day
 * subtraction (`setDate`) would land an hour off, and the cutoffs are compared
 * to the millisecond. The doubles hold rows in memory
 * and keep the repository's own comparisons (`sentAt >= since` for the count,
 * `sentAt < before` for the prune), so the rows either side of each cutoff show
 * where the boundary falls; the SQL itself is `telegram.integration.spec.ts`.
 */

const ORG = '0b3e2a1c-1111-4c5d-8e6f-70819203b4c5';
const USER = '0b3e2a1c-2222-4c5d-8e6f-70819203b4c5';
const HOST = '0b3e2a1c-3333-4c5d-8e6f-70819203b4c5';
const CHAT = '123456789';

const scope: AccessScope = {
  userId: USER,
  organizationId: ORG,
  teamIds: [],
  grants: new Map(),
  bypass: false,
};

afterEach(() => {
  vi.useRealTimers();
});

/**
 * Stops the system clock at `iso`, as `Date.now()` reads it, with the process
 * in `timeZone`: in UTC a calendar day is always 24 hours, so a DST zone is
 * what tells elapsed days from calendar ones.
 */
function freezeAt(iso: string, timeZone: string): void {
  vi.stubEnv('TZ', timeZone);
  vi.useFakeTimers({ now: new Date(iso), toFake: ['Date'] });
}

const shift = (iso: string, ms: number) => new Date(new Date(iso).getTime() + ms);

function connectedAccount(): TelegramAccountEntity {
  const account = TelegramAccountEntity.link({
    organizationId: ORG,
    userId: USER,
    hostId: HOST,
    label: 'Shop',
  });
  account.report({ state: 'connected', botId: '7012345678', username: 'shop_helper_bot' });
  return account;
}

function accountsHolding(account: TelegramAccountEntity): TelegramAccountRepositoryPort {
  return telegramAccountRepositoryFake({
    findOwnById: async (_scope, id) => (id === account.id ? Some(account) : None),
    findByHostForSystem: async (hostId) => (hostId === account.hostId ? Some(account) : None),
  } as Partial<TelegramAccountRepositoryPort>);
}

/** Messages as `sentAt`s in memory, counted and pruned with the repository's comparisons. */
function messagesAt(sentAts: Date[]) {
  const rows = [...sentAts];
  const port = {
    countBotSendsSince: vi.fn(
      async (_ref, since: Date) => rows.filter((sentAt) => sentAt >= since).length,
    ),
    pruneBefore: vi.fn(async (_ref, before: Date, limit: number) => {
      const old = rows.filter((sentAt) => sentAt < before).slice(0, limit);
      for (const sentAt of old) rows.splice(rows.indexOf(sentAt), 1);
      return old.length;
    }),
    pruneBeyond: vi.fn(async () => 0),
    findInChat: vi.fn(async () => []),
    insertMany: vi.fn(async () => []),
    recordBotSend: vi.fn(async () => {}),
  } satisfies Partial<TelegramMessageRepositoryPort>;
  return {
    port: telegramMessageRepositoryFake(port as Partial<TelegramMessageRepositoryPort>),
    rows,
  };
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

describe('SendTelegramMessageCommandHandler: the 24-hour send window', () => {
  // New York springs forward at 2026-03-08T07:00Z, so the window spans 23 local hours.
  const ZONE = 'America/New_York';
  const NOW = '2026-03-08T16:30:00.000Z';
  const CUTOFF = '2026-03-07T16:30:00.000Z';

  function send(sentAts: Date[]) {
    const account = connectedAccount();
    const messages = messagesAt(sentAts);
    const device: TelegramDevicePort = {
      reach: vi.fn(),
      link: vi.fn(),
      unlink: vi.fn(),
      send: vi.fn(async () => ({ kind: 'sent' as const, id: '43', sentAt: new Date(NOW) })),
    };
    const handler = new SendTelegramMessageCommandHandler(
      accountsHolding(account),
      messages.port,
      device,
      new TelegramMessageMapper(),
    );
    const run = handler.execute(
      new SendTelegramMessageCommand({
        scope,
        accountId: account.id,
        chat: { chatId: CHAT, chatKind: 'direct', chatName: 'Marta' },
        text: 'Green since 10:12.',
        replyToId: null,
        botId: 'bot-1',
      }),
    );
    return { run, messages, device };
  }

  /** `count` sends inside the window, the oldest exactly on its cutoff. */
  const inWindow = (count: number) =>
    Array.from({ length: count }, (_, index) => shift(CUTOFF, index * 1000));

  it('counts from exactly 24 elapsed hours back across a DST start, not the calendar day', async () => {
    freezeAt(NOW, ZONE);
    const { run, messages } = send([]);

    await run;

    const since = vi.mocked(messages.port.countBotSendsSince).mock.calls[0]?.[1];
    expect(since?.toISOString()).toBe(CUTOFF);
    expect(messages.port.countBotSendsSince).toHaveBeenCalledTimes(1);
  });

  it(`sends at ${TELEGRAM_SENDS_PER_DAY - 1} sends in the window, and the one a millisecond older does not count`, async () => {
    freezeAt(NOW, ZONE);
    const { run, messages, device } = send([
      shift(CUTOFF, -1),
      ...inWindow(TELEGRAM_SENDS_PER_DAY - 1),
    ]);

    await expect(run).resolves.toBe('43');
    expect(device.send).toHaveBeenCalledTimes(1);
    expect(messages.port.recordBotSend).toHaveBeenCalledTimes(1);
  });

  it(`refuses with TELEGRAM_009 at ${TELEGRAM_SENDS_PER_DAY}, the oldest sitting on the cutoff, and sends nothing`, async () => {
    freezeAt(NOW, ZONE);
    const { run, messages, device } = send(inWindow(TELEGRAM_SENDS_PER_DAY));

    expect(await codeOf(run)).toBe('TELEGRAM_009');
    expect(device.send).not.toHaveBeenCalled();
    expect(messages.port.recordBotSend).not.toHaveBeenCalled();
  });

  it(`refuses with TELEGRAM_009 above ${TELEGRAM_SENDS_PER_DAY} and sends nothing`, async () => {
    freezeAt(NOW, ZONE);
    const { run, messages, device } = send(inWindow(TELEGRAM_SENDS_PER_DAY + 1));

    expect(await codeOf(run)).toBe('TELEGRAM_009');
    expect(device.send).not.toHaveBeenCalled();
    expect(messages.port.recordBotSend).not.toHaveBeenCalled();
  });
});

describe('ReceiveTelegramMessagesCommandHandler: the retention cutoff', () => {
  // Ninety 24-hour days back from here crosses Madrid's DST start (2026-03-29).
  const ZONE = 'Europe/Madrid';
  const NOW = '2026-04-01T09:00:00.000Z';
  const CUTOFF = '2026-01-01T09:00:00.000Z';

  const answers = telegramAnswerResolverFake({
    decide: async () => new Map(),
    quoted: async () => new Map(),
    answer: vi.fn(async () => {}),
  } as Partial<TelegramAnswerResolver>);

  async function receive(sentAts: Date[]) {
    const messages = messagesAt(sentAts);
    await new ReceiveTelegramMessagesCommandHandler(
      accountsHolding(connectedAccount()),
      messages.port,
      new TelegramMessageMapper(),
      answers,
    ).execute(new ReceiveTelegramMessagesCommand({ hostId: HOST, messages: [] }));
    return messages;
  }

  it(`prunes from exactly ${TELEGRAM_RETENTION_DAYS} × 24 elapsed hours back across DST`, async () => {
    freezeAt(NOW, ZONE);

    const messages = await receive([]);

    const before = vi.mocked(messages.port.pruneBefore).mock.calls[0]?.[1];
    expect(before?.toISOString()).toBe(CUTOFF);
    expect(messages.port.pruneBefore).toHaveBeenCalledTimes(1);
  });

  it('deletes the message a millisecond past retention and keeps the one exactly on the cutoff', async () => {
    freezeAt(NOW, ZONE);
    const older = shift(CUTOFF, -1);
    const onCutoff = shift(CUTOFF, 0);
    const newer = shift(CUTOFF, 1);

    const messages = await receive([older, onCutoff, newer]);

    expect(await messages.port.pruneBefore.mock.results[0]?.value).toBe(1);
    expect(messages.rows.map((sentAt) => sentAt.toISOString())).toEqual([
      onCutoff.toISOString(),
      newer.toISOString(),
    ]);
  });
});
