import { setImmediate as settled } from 'node:timers/promises';
import { Logger } from '@nestjs/common';
import { FakeClock, Time } from '@oppenheimer/backend-core';
import type { HostId } from '@oppenheimer/shared';
import type { WhatsappInbound } from '@oppenheimer/shared/protocol';
import { Some } from 'oxide.ts';
import { testId } from '../../../../__tests__/ids.spec-support';
import { queryBusFake } from '../../../../__tests__/nest-fakes.spec-support';
import { scopeResolverFake } from '../../../../__tests__/platform-fakes.spec-support';
import { watchUnexpectedCalls } from '../../../../__tests__/port-fake.spec-support';
import {
  whatsappAccountRepositoryFake,
  whatsappChatGrantRepositoryFake,
  whatsappDeviceFake,
  whatsappMessageRepositoryFake,
} from '../../../__tests__/whatsapp-ports.spec-support';
import {
  WhatsappAnswerResolver,
  type WhatsappDecidedAction,
} from '../../../application/whatsapp-answer.resolver';
import { WhatsappReplyResolver } from '../../../application/whatsapp-reply.resolver';
import type { WhatsappAccountRepositoryPort } from '../../../database/whatsapp-account.repository.port';
import type { WhatsappMessageRepositoryPort } from '../../../database/whatsapp-message.repository.port';
import { WhatsappAccountEntity } from '../../../domain/whatsapp-account.entity';
import { ReceiveWhatsappMessagesCommand } from '../receive-whatsapp-messages.command';
import { ReceiveWhatsappMessagesCommandHandler } from '../receive-whatsapp-messages.command-handler';

const NOW = new Date('2026-12-01T12:00:00.000Z');
const clock = new FakeClock(Time.fromDate(NOW));

/**
 * What WhatsApp intake logs: answering the stored messages runs after intake
 * answers, and when it fails it reports one error with the account and the
 * stack, never the messages; intake whose answering went logs nothing. What
 * breaks this: an error per message, the words or the sender in the record, a
 * failure that reaches intake's caller, or a line for a batch answered. The
 * host and the stores are offline doubles that throw on any call a case does
 * not expect; what each message comes to is the answer resolver's spec.
 */

const guarded = watchUnexpectedCalls();

afterEach(() => {
  vi.restoreAllMocks();
});

const HOST = testId<HostId>('host-1');

function account(): WhatsappAccountEntity {
  return WhatsappAccountEntity.link({
    organizationId: testId('org-1'),
    userId: testId('owner-1'),
    hostId: HOST,
    label: 'Spare',
  });
}

function accounts(linked: WhatsappAccountEntity) {
  return guarded(
    whatsappAccountRepositoryFake({
      findByHostForSystem: vi.fn<WhatsappAccountRepositoryPort['findByHostForSystem']>(async () =>
        Some(linked),
      ),
    }),
  );
}

function messages() {
  return guarded(
    whatsappMessageRepositoryFake({
      insertMany: vi.fn<WhatsappMessageRepositoryPort['insertMany']>(async (drafts) =>
        drafts.map((draft, index) => ({
          ...draft,
          id: `row-${index}`,
          seq: `${index}`,
          place: null,
        })),
      ),
      pruneBefore: vi.fn<WhatsappMessageRepositoryPort['pruneBefore']>(async () => 0),
      pruneBeyond: vi.fn<WhatsappMessageRepositoryPort['pruneBeyond']>(async () => 0),
    }),
  );
}

const grants = () => guarded(whatsappChatGrantRepositoryFake());

const device = () => guarded(whatsappDeviceFake());

const scopes = () => guarded(scopeResolverFake());

/** The intake over offline doubles: every message a "stop", so the batch is answered. */
function setup(answered: () => Promise<void>) {
  const linked = account();
  const accountRows = accounts(linked);
  const messageRows = messages();
  const answers = new WhatsappAnswerResolver(
    // The bus is Nest's class, not a port: nothing on this path may ask it anything.
    guarded(queryBusFake()),
    scopes(),
    new WhatsappReplyResolver(device(), messageRows),
    grants(),
    accountRows,
    messageRows,
  );
  const stop: WhatsappDecidedAction = { kind: 'stop' };
  vi.spyOn(answers, 'decide').mockImplementation(async (_account, drafts) => ({
    drafts: [...drafts],
    actionOf: () => stop,
  }));
  const answer = vi.spyOn(answers, 'answer').mockImplementation(answered);
  const handler = new ReceiveWhatsappMessagesCommandHandler(
    accountRows,
    messageRows,
    answers,
    clock,
  );
  return { linked, handler, answer };
}

const inbound = (id: string): WhatsappInbound => ({
  key: `34600333444@s.whatsapp.net/${id}`,
  id,
  chatId: '34600333444@s.whatsapp.net',
  chatKind: 'direct',
  senderId: '34600333444@s.whatsapp.net',
  senderName: 'Marta',
  fromMe: false,
  text: 'stop',
  sentAt: NOW.toISOString(),
});

function spyOnLogs() {
  return {
    log: vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined),
    warn: vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined),
    error: vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined),
  };
}

describe('what WhatsApp intake logs', () => {
  it('reports one error with the account and the stack when answering a batch fails, and still acks every key', async () => {
    const logs = spyOnLogs();
    const failure = new Error('the host went away');
    const { linked, handler, answer } = setup(() => Promise.reject(failure));
    const batch = [inbound('3EB0'), inbound('3EB1')];

    await expect(
      handler.execute(new ReceiveWhatsappMessagesCommand({ hostId: HOST, messages: batch })),
    ).resolves.toEqual(batch.map((message) => message.key));
    await settled();

    expect(answer).toHaveBeenCalledTimes(1);
    expect(logs.error.mock.calls).toStrictEqual([
      [{ message: 'Answering WhatsApp messages failed', accountId: linked.id }, failure.stack],
    ]);
    expect(logs.warn).not.toHaveBeenCalled();
    expect(logs.log).not.toHaveBeenCalled();
  });

  it('logs nothing for a batch it answered', async () => {
    const logs = spyOnLogs();
    const { handler, answer } = setup(async () => undefined);

    await handler.execute(
      new ReceiveWhatsappMessagesCommand({ hostId: HOST, messages: [inbound('3EB0')] }),
    );
    await settled();

    expect(answer).toHaveBeenCalledTimes(1);
    expect(logs.log).not.toHaveBeenCalled();
    expect(logs.warn).not.toHaveBeenCalled();
    expect(logs.error).not.toHaveBeenCalled();
  });
});
