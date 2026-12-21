import { setImmediate as settled } from 'node:timers/promises';
import { Logger } from '@nestjs/common';
import type { TelegramInbound } from '@oppenheimer/shared/protocol';
import { Some } from 'oxide.ts';
import { TelegramAnswerResolver } from '../../../application/telegram-answer.resolver';
import type { TelegramDevicePort } from '../../../application/telegram-device.port';
import { TelegramReplyResolver } from '../../../application/telegram-reply.resolver';
import type { TelegramAccountRepositoryPort } from '../../../database/telegram-account.repository.port';
import type { TelegramMessageRepositoryPort } from '../../../database/telegram-message.repository.port';
import { TelegramAccountEntity } from '../../../domain/telegram-account.entity';
import type { TelegramMessageDraft } from '../../../domain/telegram-message.types';
import { TelegramMessageMapper } from '../../../telegram-message.mapper';
import { ReceiveTelegramMessagesCommand } from '../receive-telegram-messages.command';
import { ReceiveTelegramMessagesCommandHandler } from '../receive-telegram-messages.command-handler';

/**
 * What Telegram intake logs: answering the stored messages runs after intake
 * answers, and when it fails it reports one error with the account and the
 * stack, never the messages; intake whose answering went logs nothing. What
 * breaks this: an error per message, the text or the sender in the record, a
 * failure that reaches intake's caller, or a line for a batch answered. The
 * host and the stores are offline doubles that throw on any call a case does
 * not expect; what each message comes to is the answer resolver's spec.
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

const HOST = 'host-1';

function account(): TelegramAccountEntity {
  return TelegramAccountEntity.link({
    organizationId: 'org-1',
    userId: 'owner-1',
    hostId: HOST,
    label: 'Shop',
  });
}

function accounts(linked: TelegramAccountEntity): TelegramAccountRepositoryPort {
  return {
    findAllOwn: unexpected('accounts.findAllOwn'),
    findOwnById: unexpected('accounts.findOwnById'),
    findByHostForSystem: vi.fn<TelegramAccountRepositoryPort['findByHostForSystem']>(async () =>
      Some(linked),
    ),
    findByIdForSystem: unexpected('accounts.findByIdForSystem'),
    insert: unexpected('accounts.insert'),
    save: unexpected('accounts.save'),
    saveAnswering: unexpected('accounts.saveAnswering'),
    saveOwnerLink: unexpected('accounts.saveOwnerLink'),
    delete: unexpected('accounts.delete'),
    saveOwner: unexpected('accounts.saveOwner'),
  };
}

function messages(): TelegramMessageRepositoryPort {
  return {
    insertMany: vi.fn<TelegramMessageRepositoryPort['insertMany']>(
      async (drafts: readonly TelegramMessageDraft[]) => [...drafts],
    ),
    wroteInChatSince: unexpected('messages.wroteInChatSince'),
    recordBotSend: unexpected('messages.recordBotSend'),
    pruneBefore: vi.fn<TelegramMessageRepositoryPort['pruneBefore']>(async () => 0),
    pruneBeyond: vi.fn<TelegramMessageRepositoryPort['pruneBeyond']>(async () => 0),
    findChats: unexpected('messages.findChats'),
    findChat: unexpected('messages.findChat'),
    findInChat: unexpected('messages.findInChat'),
    search: unexpected('messages.search'),
    findByExternalId: unexpected('messages.findByExternalId'),
    countBotSendsSince: unexpected('messages.countBotSendsSince'),
  };
}

const device: TelegramDevicePort = {
  reach: unexpected('device.reach'),
  link: unexpected('device.link'),
  unlink: unexpected('device.unlink'),
  send: unexpected('device.send'),
};

/** The intake over offline doubles, with what answering comes to set by the case. */
function setup(answered: () => Promise<void>) {
  const linked = account();
  const accountRows = accounts(linked);
  const messageRows = messages();
  const mapper = new TelegramMessageMapper();
  const answers = new TelegramAnswerResolver(
    accountRows,
    messageRows,
    new TelegramReplyResolver(device, messageRows, mapper),
  );
  vi.spyOn(answers, 'decide').mockResolvedValue(new Map());
  vi.spyOn(answers, 'quoted').mockResolvedValue(new Map());
  const answer = vi.spyOn(answers, 'answer').mockImplementation(answered);
  const handler = new ReceiveTelegramMessagesCommandHandler(
    accountRows,
    messageRows,
    mapper,
    answers,
  );
  return { linked, handler, answer };
}

const inbound = (id: string): TelegramInbound => ({
  key: `123456789/${id}`,
  id,
  chatId: '123456789',
  chatKind: 'direct',
  senderId: '123456789',
  senderName: 'Marta',
  senderUsername: 'martav',
  text: 'Is the build green?',
  sentAt: new Date().toISOString(),
});

function spyOnLogs() {
  return {
    log: vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined),
    warn: vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined),
    error: vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined),
  };
}

describe('what Telegram intake logs', () => {
  it('reports one error with the account and the stack when answering a batch fails, and still acks every key', async () => {
    const logs = spyOnLogs();
    const failure = new Error('the host went away');
    const { linked, handler, answer } = setup(() => Promise.reject(failure));
    const batch = [inbound('42'), inbound('43')];

    await expect(
      handler.execute(new ReceiveTelegramMessagesCommand({ hostId: HOST, messages: batch })),
    ).resolves.toEqual(batch.map((message) => message.key));
    await settled();

    expect(answer).toHaveBeenCalledTimes(1);
    expect(logs.error.mock.calls).toStrictEqual([
      [{ message: 'Answering Telegram messages failed', accountId: linked.id }, failure.stack],
    ]);
    expect(logs.warn).not.toHaveBeenCalled();
    expect(logs.log).not.toHaveBeenCalled();
  });

  it('logs nothing for a batch it answered', async () => {
    const logs = spyOnLogs();
    const { handler, answer } = setup(async () => undefined);

    await handler.execute(
      new ReceiveTelegramMessagesCommand({ hostId: HOST, messages: [inbound('42')] }),
    );
    await settled();

    expect(answer).toHaveBeenCalledTimes(1);
    expect(logs.log).not.toHaveBeenCalled();
    expect(logs.warn).not.toHaveBeenCalled();
    expect(logs.error).not.toHaveBeenCalled();
  });
});
