import { setImmediate as settled } from 'node:timers/promises';
import { Logger } from '@nestjs/common';
import { Duration, FakeClock, Time } from '@oppenheimer/backend-core';
import { type HostId, TELEGRAM_RETENTION_DAYS } from '@oppenheimer/shared';
import type { TelegramInbound } from '@oppenheimer/shared/protocol';
import { Some } from 'oxide.ts';
import { testId } from '../../../../__tests__/ids.spec-support';
import { watchUnexpectedCalls } from '../../../../__tests__/port-fake.spec-support';
import {
  telegramAccountRepositoryFake,
  telegramDeviceFake,
  telegramMessageRepositoryFake,
} from '../../../__tests__/telegram-ports.spec-support';
import { TelegramAnswerResolver } from '../../../application/telegram-answer.resolver';
import { TelegramReplyResolver } from '../../../application/telegram-reply.resolver';
import type { TelegramAccountRepositoryPort } from '../../../database/telegram-account.repository.port';
import type { TelegramMessageRepositoryPort } from '../../../database/telegram-message.repository.port';
import { TelegramAccountEntity } from '../../../domain/telegram-account.entity';
import type { TelegramMessageDraft } from '../../../domain/telegram-message.types';
import { ReceiveTelegramMessagesCommand } from '../receive-telegram-messages.command';
import { ReceiveTelegramMessagesCommandHandler } from '../receive-telegram-messages.command-handler';

/**
 * What Telegram intake logs, and the one instant it reads a batch at: answering the stored messages runs after intake
 * answers, and when it fails it reports one error with the account and the
 * stack, never the messages; intake whose answering went logs nothing. What
 * breaks this: an error per message, the text or the sender in the record, a
 * failure that reaches intake's caller, or a line for a batch answered. The
 * host and the stores are offline doubles that throw on any call a case does
 * not expect; what each message comes to is the answer resolver's spec.
 */

const guarded = watchUnexpectedCalls();

afterEach(() => {
  vi.restoreAllMocks();
});

const HOST = testId<HostId>('host-1');

function account(): TelegramAccountEntity {
  return TelegramAccountEntity.link({
    organizationId: testId('org-1'),
    userId: testId('owner-1'),
    hostId: HOST,
    label: 'Shop',
  });
}

function accounts(linked: TelegramAccountEntity) {
  return guarded(
    telegramAccountRepositoryFake({
      findByHostForSystem: vi.fn<TelegramAccountRepositoryPort['findByHostForSystem']>(async () =>
        Some(linked),
      ),
    }),
  );
}

function messages() {
  return guarded(
    telegramMessageRepositoryFake({
      insertMany: vi.fn<TelegramMessageRepositoryPort['insertMany']>(
        async (drafts: readonly TelegramMessageDraft[]) => [...drafts],
      ),
      pruneBefore: vi.fn<TelegramMessageRepositoryPort['pruneBefore']>(async () => 0),
      pruneBeyond: vi.fn<TelegramMessageRepositoryPort['pruneBeyond']>(async () => 0),
    }),
  );
}

const device = () => guarded(telegramDeviceFake());

/** The intake over offline doubles, with what answering comes to set by the case. */
function setup(answered: () => Promise<void>) {
  const clock = new FakeClock(Time.fromDate(new Date('2026-04-01T09:00:00.000Z')));
  const linked = account();
  const accountRows = accounts(linked);
  const messageRows = messages();
  const answers = new TelegramAnswerResolver(
    accountRows,
    messageRows,
    new TelegramReplyResolver(device(), messageRows),
  );
  const decide = vi.spyOn(answers, 'decide').mockResolvedValue(new Map());
  vi.spyOn(answers, 'quoted').mockResolvedValue(new Map());
  const answer = vi.spyOn(answers, 'answer').mockImplementation(answered);
  const handler = new ReceiveTelegramMessagesCommandHandler(
    accountRows,
    messageRows,
    answers,
    clock,
  );
  return { linked, handler, decide, answer, clock, messageRows };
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

describe('the instant a batch is read at', () => {
  // What breaks this: the clock read again for each step, so a batch stored slowly
  // is late, pruned or answered by another instant than the one it was judged at.
  it('judges, prunes and answers a batch at the one instant it came', async () => {
    const { handler, decide, answer, clock, messageRows } = setup(async () => undefined);
    const came = clock.now().toDate();
    decide.mockImplementation(async () => {
      clock.advance(Duration.minutes(5));
      return new Map();
    });

    await handler.execute(
      new ReceiveTelegramMessagesCommand({ hostId: HOST, messages: [inbound('42')] }),
    );

    expect(decide.mock.calls[0]?.[2]).toEqual(came);
    expect(answer.mock.calls[0]?.[3]).toEqual(came);
    expect(messageRows.pruneBefore).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      Time.fromDate(came).subtract(Duration.days(TELEGRAM_RETENTION_DAYS)).toDate(),
      expect.any(Number),
    );
  });
});
