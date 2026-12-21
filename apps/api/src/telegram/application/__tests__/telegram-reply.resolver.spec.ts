import { Logger } from '@nestjs/common';
import type { Mock } from 'vitest';
import type { TelegramMessageRepositoryPort } from '../../database/telegram-message.repository.port';
import { TelegramAccountEntity } from '../../domain/telegram-account.entity';
import { TelegramMessageMapper } from '../../telegram-message.mapper';
import type { TelegramDevicePort, TelegramSendOutcome } from '../telegram-device.port';
import { TelegramReplyResolver } from '../telegram-reply.resolver';

/**
 * What a Telegram reply logs: a part the host did not send warns once with
 * the account, the outcome and, for a runner's refusal, its code, and stops
 * the reply there; a reply that went logs nothing. What breaks this: a warn
 * per remaining part, the reply's text, the chat or the refusal's detail in
 * the record, or a log line for a reply that was sent. The host and the
 * message store are offline doubles that throw on any call a case does not
 * expect.
 */

const strays: string[] = [];

afterEach(() => {
  vi.restoreAllMocks();
  const seen = strays.splice(0);
  expect(seen, 'calls no case expected').toEqual([]);
});

function unexpected(call: string): () => never {
  return () => {
    strays.push(call);
    throw new Error(`Unexpected call: ${call}`);
  };
}

function account(): TelegramAccountEntity {
  return TelegramAccountEntity.link({
    organizationId: 'org-1',
    userId: 'owner-1',
    hostId: 'host-1',
    label: 'Shop',
  });
}

function device(outcomes: TelegramSendOutcome[]): TelegramDevicePort & {
  send: Mock<TelegramDevicePort['send']>;
} {
  return {
    reach: unexpected('device.reach'),
    link: unexpected('device.link'),
    unlink: unexpected('device.unlink'),
    send: vi.fn<TelegramDevicePort['send']>(async () => {
      const next = outcomes.shift();
      if (!next) return unexpected('device.send past the outcomes given')();
      return next;
    }),
  };
}

function messages(): TelegramMessageRepositoryPort & {
  recordBotSend: Mock<TelegramMessageRepositoryPort['recordBotSend']>;
} {
  return {
    insertMany: unexpected('messages.insertMany'),
    wroteInChatSince: unexpected('messages.wroteInChatSince'),
    recordBotSend: vi.fn<TelegramMessageRepositoryPort['recordBotSend']>(async () => undefined),
    pruneBefore: unexpected('messages.pruneBefore'),
    pruneBeyond: unexpected('messages.pruneBeyond'),
    findChats: unexpected('messages.findChats'),
    findChat: unexpected('messages.findChat'),
    findInChat: unexpected('messages.findInChat'),
    search: unexpected('messages.search'),
    findByExternalId: unexpected('messages.findByExternalId'),
    countBotSendsSince: unexpected('messages.countBotSendsSince'),
  };
}

function spyOnLogs() {
  return {
    log: vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined),
    warn: vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined),
    error: vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined),
  };
}

const TARGET = { chatId: '123456789', chatName: 'Marta', replyToId: '42' };
/** Longer than one Telegram message, so the reply goes in two parts. */
const TWO_PARTS = `${'a'.repeat(4000)} ${'b'.repeat(200)}`;

describe('what a Telegram reply logs', () => {
  it('warns once with the runner’s code when it refuses a part, never its detail or the text, and sends nothing after it', async () => {
    const logs = spyOnLogs();
    const linked = account();
    const host = device([{ kind: 'failed', code: 'TG_004', detail: 'Forbidden: bot was blocked' }]);
    const store = messages();
    const replies = new TelegramReplyResolver(host, store, new TelegramMessageMapper());

    await expect(replies.send(linked, TARGET, TWO_PARTS, 'bot-1')).resolves.toBe(0);

    expect(host.send).toHaveBeenCalledTimes(1);
    expect(store.recordBotSend).not.toHaveBeenCalled();
    expect(logs.warn.mock.calls).toStrictEqual([
      [
        {
          message: 'A Telegram reply was not sent',
          accountId: linked.id,
          outcome: 'failed',
          code: 'TG_004',
        },
      ],
    ]);
    expect(logs.log).not.toHaveBeenCalled();
    expect(logs.error).not.toHaveBeenCalled();
  });

  it('warns once with the outcome alone when the host was offline after a part went', async () => {
    const logs = spyOnLogs();
    const linked = account();
    const host = device([
      { kind: 'sent', id: '43', sentAt: new Date('2026-12-21T10:00:00Z') },
      { kind: 'host_offline' },
    ]);
    const store = messages();
    const replies = new TelegramReplyResolver(host, store, new TelegramMessageMapper());

    await expect(replies.send(linked, TARGET, TWO_PARTS, null)).resolves.toBe(1);

    expect(store.recordBotSend).toHaveBeenCalledTimes(1);
    expect(logs.warn.mock.calls).toStrictEqual([
      [{ message: 'A Telegram reply was not sent', accountId: linked.id, outcome: 'host_offline' }],
    ]);
    expect(logs.error).not.toHaveBeenCalled();
  });

  it('logs nothing for a reply every part of which went', async () => {
    const logs = spyOnLogs();
    const host = device([
      { kind: 'sent', id: '43', sentAt: new Date('2026-12-21T10:00:00Z') },
      { kind: 'sent', id: '44', sentAt: new Date('2026-12-21T10:00:01Z') },
    ]);
    const store = messages();
    const replies = new TelegramReplyResolver(host, store, new TelegramMessageMapper());

    await expect(replies.send(account(), TARGET, TWO_PARTS, 'bot-1')).resolves.toBe(2);

    expect(store.recordBotSend).toHaveBeenCalledTimes(2);
    expect(logs.log).not.toHaveBeenCalled();
    expect(logs.warn).not.toHaveBeenCalled();
    expect(logs.error).not.toHaveBeenCalled();
  });
});
