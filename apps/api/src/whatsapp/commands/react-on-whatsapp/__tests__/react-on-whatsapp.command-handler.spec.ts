import { Logger } from '@nestjs/common';
import type { Mock } from 'vitest';
import { WhatsappAnsweringBotResolver } from '../../../application/whatsapp-answering-bot.resolver';
import type {
  WhatsappDevicePort,
  WhatsappSendOutcome,
} from '../../../application/whatsapp-device.port';
import type { WhatsappAccountRepositoryPort } from '../../../database/whatsapp-account.repository.port';
import type { WhatsappChatGrantRepositoryPort } from '../../../database/whatsapp-chat-grant.repository.port';
import type { WhatsappMessageRepositoryPort } from '../../../database/whatsapp-message.repository.port';
import { WhatsappAccountEntity } from '../../../domain/whatsapp-account.entity';
import type { WhatsappMessage } from '../../../domain/whatsapp-message.types';
import { ReactOnWhatsappCommand } from '../react-on-whatsapp.command';
import { ReactOnWhatsappCommandHandler } from '../react-on-whatsapp.command-handler';

/**
 * What a bot's WhatsApp reaction logs: one the host did not send warns once
 * with the account, the outcome and, for a runner's refusal, its code; one
 * that went logs nothing. What breaks this: the emoji, the message or the
 * refusal's detail in the record, a second line for one reaction, or a line
 * for one that was sent. Whether the bot still answers the chat is the
 * answering resolver's spec; here it does. The host and the stores are
 * offline doubles that throw on any call a case does not expect.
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

const CHAT = '34600333444@s.whatsapp.net';

function account(): WhatsappAccountEntity {
  return WhatsappAccountEntity.link({
    organizationId: 'org-1',
    userId: 'owner-1',
    hostId: 'host-1',
    label: 'Spare',
  });
}

function stored(linked: WhatsappAccountEntity): WhatsappMessage {
  return {
    id: 'row-1',
    accountId: linked.id,
    organizationId: linked.organizationId,
    externalId: '3EB0',
    chatId: CHAT,
    chatKind: 'direct',
    chatName: 'Marta',
    senderId: CHAT,
    senderName: 'Marta',
    fromMe: false,
    text: 'Are we still on for Tuesday?',
    media: null,
    quotedId: null,
    sentAt: new Date('2026-12-21T10:00:00Z'),
    sentByBotId: null,
    voiceSeconds: null,
    transcript: null,
  };
}

function messages(message: WhatsappMessage): WhatsappMessageRepositoryPort {
  return {
    insertMany: unexpected('messages.insertMany'),
    recordBotSend: unexpected('messages.recordBotSend'),
    pruneBefore: unexpected('messages.pruneBefore'),
    pruneBeyond: unexpected('messages.pruneBeyond'),
    findChats: unexpected('messages.findChats'),
    findInChat: unexpected('messages.findInChat'),
    search: unexpected('messages.search'),
    findByExternalId: unexpected('messages.findByExternalId'),
    findById: vi.fn<WhatsappMessageRepositoryPort['findById']>(async (_ref, id) =>
      id === message.id ? message : null,
    ),
    saveTranscript: unexpected('messages.saveTranscript'),
    findSwitchedBot: unexpected('messages.findSwitchedBot'),
    findStored: unexpected('messages.findStored'),
    findUnanswered: unexpected('messages.findUnanswered'),
    countBotSendsSince: unexpected('messages.countBotSendsSince'),
  };
}

function device(outcome: WhatsappSendOutcome): WhatsappDevicePort & {
  react: Mock<WhatsappDevicePort['react']>;
} {
  return {
    reach: unexpected('device.reach'),
    link: unexpected('device.link'),
    unlink: unexpected('device.unlink'),
    send: unexpected('device.send'),
    sendVoice: unexpected('device.sendVoice'),
    react: vi.fn<WhatsappDevicePort['react']>(async () => outcome),
    voiceNote: unexpected('device.voiceNote'),
    image: unexpected('device.image'),
  };
}

const accounts: WhatsappAccountRepositoryPort = {
  findAllOwn: unexpected('accounts.findAllOwn'),
  findOwnById: unexpected('accounts.findOwnById'),
  findByHostForSystem: unexpected('accounts.findByHostForSystem'),
  findByIdForSystem: unexpected('accounts.findByIdForSystem'),
  insert: unexpected('accounts.insert'),
  save: unexpected('accounts.save'),
  saveAnswering: unexpected('accounts.saveAnswering'),
  saveOwnerCode: unexpected('accounts.saveOwnerCode'),
  saveOwnerMove: unexpected('accounts.saveOwnerMove'),
  saveOwner: unexpected('accounts.saveOwner'),
  delete: unexpected('accounts.delete'),
};

const grants: WhatsappChatGrantRepositoryPort = {
  findAll: unexpected('grants.findAll'),
  findById: unexpected('grants.findById'),
  findByChat: unexpected('grants.findByChat'),
  count: unexpected('grants.count'),
  insert: unexpected('grants.insert'),
  save: unexpected('grants.save'),
  delete: unexpected('grants.delete'),
};

/** A reaction in a chat the bot still answers, with what the host makes of it set by the case. */
function setup(outcome: WhatsappSendOutcome) {
  const linked = account();
  const message = stored(linked);
  const rows = messages(message);
  const host = device(outcome);
  const answering = new WhatsappAnsweringBotResolver(accounts, rows, grants);
  vi.spyOn(answering, 'answering').mockResolvedValue({ account: linked });
  const handler = new ReactOnWhatsappCommandHandler(host, rows, answering);
  const react = () =>
    handler.execute(
      new ReactOnWhatsappCommand({
        organizationId: linked.organizationId,
        accountId: linked.id,
        chatId: CHAT,
        messageRowId: message.id,
        emoji: '👍',
        botId: 'bot-1',
      }),
    );
  return { linked, host, react };
}

function spyOnLogs() {
  return {
    log: vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined),
    warn: vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined),
    error: vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined),
  };
}

describe('what a WhatsApp reaction logs', () => {
  it('warns once with the runner’s code when it refuses the reaction, never its detail, the emoji or the message', async () => {
    const logs = spyOnLogs();
    const { linked, host, react } = setup({
      kind: 'failed',
      code: 'WHATSAPP_004',
      detail: 'budget spent for 34600333444',
    });

    await expect(react()).resolves.toBe(false);

    expect(host.react).toHaveBeenCalledTimes(1);
    expect(logs.warn.mock.calls).toStrictEqual([
      [
        {
          message: 'A WhatsApp reaction was not sent',
          accountId: linked.id,
          outcome: 'failed',
          code: 'WHATSAPP_004',
        },
      ],
    ]);
    expect(logs.log).not.toHaveBeenCalled();
    expect(logs.error).not.toHaveBeenCalled();
  });

  it('warns once with the outcome alone when the host’s runner predates reactions', async () => {
    const logs = spyOnLogs();
    const { linked, react } = setup({ kind: 'not_supported' });

    await expect(react()).resolves.toBe(false);

    expect(logs.warn.mock.calls).toStrictEqual([
      [
        {
          message: 'A WhatsApp reaction was not sent',
          accountId: linked.id,
          outcome: 'not_supported',
        },
      ],
    ]);
    expect(logs.error).not.toHaveBeenCalled();
  });

  it('logs nothing for a reaction that went', async () => {
    const logs = spyOnLogs();
    const { react } = setup({ kind: 'sent', id: 'wa-9', sentAt: new Date('2026-12-21T10:01:00Z') });

    await expect(react()).resolves.toBe(true);

    expect(logs.log).not.toHaveBeenCalled();
    expect(logs.warn).not.toHaveBeenCalled();
    expect(logs.error).not.toHaveBeenCalled();
  });
});
