import { setImmediate as settled } from 'node:timers/promises';
import { Logger } from '@nestjs/common';
import type { ScopeResolverPort } from '@oppenheimer/backend-authz';
import type { WhatsappInbound } from '@oppenheimer/shared/protocol';
import { Some } from 'oxide.ts';
import { queryBusFake } from '../../../../__tests__/nest-fakes.spec-support';
import {
  WhatsappAnswerResolver,
  type WhatsappDecidedAction,
} from '../../../application/whatsapp-answer.resolver';
import type { WhatsappDevicePort } from '../../../application/whatsapp-device.port';
import { WhatsappReplyResolver } from '../../../application/whatsapp-reply.resolver';
import type { WhatsappAccountRepositoryPort } from '../../../database/whatsapp-account.repository.port';
import type { WhatsappChatGrantRepositoryPort } from '../../../database/whatsapp-chat-grant.repository.port';
import type { WhatsappMessageRepositoryPort } from '../../../database/whatsapp-message.repository.port';
import { WhatsappAccountEntity } from '../../../domain/whatsapp-account.entity';
import { WhatsappMessageMapper } from '../../../whatsapp-message.mapper';
import { ReceiveWhatsappMessagesCommand } from '../receive-whatsapp-messages.command';
import { ReceiveWhatsappMessagesCommandHandler } from '../receive-whatsapp-messages.command-handler';

/**
 * What WhatsApp intake logs: answering the stored messages runs after intake
 * answers, and when it fails it reports one error with the account and the
 * stack, never the messages; intake whose answering went logs nothing. What
 * breaks this: an error per message, the words or the sender in the record, a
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

function account(): WhatsappAccountEntity {
  return WhatsappAccountEntity.link({
    organizationId: 'org-1',
    userId: 'owner-1',
    hostId: HOST,
    label: 'Spare',
  });
}

function accounts(linked: WhatsappAccountEntity): WhatsappAccountRepositoryPort {
  return {
    findAllOwn: unexpected('accounts.findAllOwn'),
    findOwnById: unexpected('accounts.findOwnById'),
    findByHostForSystem: vi.fn<WhatsappAccountRepositoryPort['findByHostForSystem']>(async () =>
      Some(linked),
    ),
    findByIdForSystem: unexpected('accounts.findByIdForSystem'),
    insert: unexpected('accounts.insert'),
    save: unexpected('accounts.save'),
    saveAnswering: unexpected('accounts.saveAnswering'),
    saveOwnerCode: unexpected('accounts.saveOwnerCode'),
    saveOwnerMove: unexpected('accounts.saveOwnerMove'),
    saveOwner: unexpected('accounts.saveOwner'),
    delete: unexpected('accounts.delete'),
  };
}

function messages(): WhatsappMessageRepositoryPort {
  return {
    insertMany: vi.fn<WhatsappMessageRepositoryPort['insertMany']>(async (drafts) =>
      drafts.map((draft, index) => ({
        ...draft,
        id: `row-${index}`,
        seq: `${index}`,
        place: null,
      })),
    ),
    recordBotSend: unexpected('messages.recordBotSend'),
    pruneBefore: vi.fn<WhatsappMessageRepositoryPort['pruneBefore']>(async () => 0),
    pruneBeyond: vi.fn<WhatsappMessageRepositoryPort['pruneBeyond']>(async () => 0),
    findChats: unexpected('messages.findChats'),
    findInChat: unexpected('messages.findInChat'),
    search: unexpected('messages.search'),
    findByExternalId: unexpected('messages.findByExternalId'),
    findById: unexpected('messages.findById'),
    saveTranscript: unexpected('messages.saveTranscript'),
    findSwitchedBot: unexpected('messages.findSwitchedBot'),
    findStored: unexpected('messages.findStored'),
    findUnanswered: unexpected('messages.findUnanswered'),
    countBotSendsSince: unexpected('messages.countBotSendsSince'),
  };
}

const grants: WhatsappChatGrantRepositoryPort = {
  findAll: unexpected('grants.findAll'),
  findById: unexpected('grants.findById'),
  findByChat: unexpected('grants.findByChat'),
  count: unexpected('grants.count'),
  insert: unexpected('grants.insert'),
  save: unexpected('grants.save'),
  delete: unexpected('grants.delete'),
};

const device: WhatsappDevicePort = {
  reach: unexpected('device.reach'),
  link: unexpected('device.link'),
  unlink: unexpected('device.unlink'),
  send: unexpected('device.send'),
  sendVoice: unexpected('device.sendVoice'),
  react: unexpected('device.react'),
  voiceNote: unexpected('device.voiceNote'),
  image: unexpected('device.image'),
};

const scopes: ScopeResolverPort = { resolve: unexpected('scopes.resolve') };

/** The intake over offline doubles: every message a "stop", so the batch is answered. */
function setup(answered: () => Promise<void>) {
  const linked = account();
  const accountRows = accounts(linked);
  const messageRows = messages();
  const mapper = new WhatsappMessageMapper();
  const answers = new WhatsappAnswerResolver(
    // The bus is Nest's class, not a port: nothing on this path may ask it anything.
    queryBusFake(unexpected('queryBus.execute')),
    scopes,
    new WhatsappReplyResolver(device, messageRows, mapper),
    grants,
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
    mapper,
    answers,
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
  sentAt: new Date().toISOString(),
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
