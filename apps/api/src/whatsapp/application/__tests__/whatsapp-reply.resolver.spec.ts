import { Logger } from '@nestjs/common';
import { WHATSAPP_TEXT_MAX_CHARS } from '@oppenheimer/shared/protocol';
import type { Mock } from 'vitest';
import type { WhatsappMessageRepositoryPort } from '../../database/whatsapp-message.repository.port';
import { WhatsappAccountEntity } from '../../domain/whatsapp-account.entity';
import { WhatsappMessageMapper } from '../../whatsapp-message.mapper';
import type { WhatsappDevicePort, WhatsappSendOutcome } from '../whatsapp-device.port';
import { WhatsappReplyResolver } from '../whatsapp-reply.resolver';

/**
 * What a WhatsApp reply logs: a text part or a voice note the host did not
 * send warns once with the account, the outcome and, for a runner's refusal,
 * its code; a reply that went logs nothing. What breaks this: a warn per
 * remaining part, the reply's words or audio, the chat or the refusal's
 * detail in the record, or a log line for a reply that was sent. The host and
 * the message store are offline doubles that throw on any call a case does
 * not expect.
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

function account(): WhatsappAccountEntity {
  return WhatsappAccountEntity.link({
    organizationId: 'org-1',
    userId: 'owner-1',
    hostId: 'host-1',
    label: 'Spare',
  });
}

function device(outcomes: WhatsappSendOutcome[]): WhatsappDevicePort & {
  send: Mock<WhatsappDevicePort['send']>;
  sendVoice: Mock<WhatsappDevicePort['sendVoice']>;
} {
  const next = (call: string) => {
    const outcome = outcomes.shift();
    if (!outcome) return unexpected(`${call} past the outcomes given`)();
    return outcome;
  };
  return {
    reach: unexpected('device.reach'),
    link: unexpected('device.link'),
    unlink: unexpected('device.unlink'),
    send: vi.fn<WhatsappDevicePort['send']>(async () => next('device.send')),
    sendVoice: vi.fn<WhatsappDevicePort['sendVoice']>(async () => next('device.sendVoice')),
    react: unexpected('device.react'),
    voiceNote: unexpected('device.voiceNote'),
    image: unexpected('device.image'),
  };
}

function messages(): WhatsappMessageRepositoryPort & {
  recordBotSend: Mock<WhatsappMessageRepositoryPort['recordBotSend']>;
} {
  return {
    insertMany: unexpected('messages.insertMany'),
    recordBotSend: vi.fn<WhatsappMessageRepositoryPort['recordBotSend']>(async () => undefined),
    pruneBefore: unexpected('messages.pruneBefore'),
    pruneBeyond: unexpected('messages.pruneBeyond'),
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

function spyOnLogs() {
  return {
    log: vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined),
    warn: vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined),
    error: vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined),
  };
}

const TARGET = {
  chatId: '34600111222@s.whatsapp.net',
  quote: { id: 'msg-1', senderId: '34600111222@s.whatsapp.net' },
};
/** Longer than one WhatsApp message, so the reply goes in two parts. */
const TWO_PARTS = `${'a'.repeat(WHATSAPP_TEXT_MAX_CHARS - 10)} ${'b'.repeat(200)}`;
const VOICE = { audio: Buffer.from('ogg'), seconds: 3 };
const SENT = (id: string): WhatsappSendOutcome => ({
  kind: 'sent',
  id,
  sentAt: new Date('2026-12-21T10:00:00Z'),
});

describe('what a WhatsApp reply logs', () => {
  it('warns once with the runner’s code when it refuses a part, never its detail or the words, and sends nothing after it', async () => {
    const logs = spyOnLogs();
    const linked = account();
    const host = device([
      { kind: 'failed', code: 'WHATSAPP_003', detail: 'not-authorized for 34600111222' },
    ]);
    const store = messages();
    const replies = new WhatsappReplyResolver(host, store, new WhatsappMessageMapper());

    await expect(replies.send(linked, TARGET, TWO_PARTS, 'bot-1')).resolves.toBe(0);

    expect(host.send).toHaveBeenCalledTimes(1);
    expect(store.recordBotSend).not.toHaveBeenCalled();
    expect(logs.warn.mock.calls).toStrictEqual([
      [
        {
          message: 'A WhatsApp reply was not sent',
          accountId: linked.id,
          outcome: 'failed',
          code: 'WHATSAPP_003',
        },
      ],
    ]);
    expect(logs.log).not.toHaveBeenCalled();
    expect(logs.error).not.toHaveBeenCalled();
  });

  it('warns once with the outcome alone when the host timed out after a part went', async () => {
    const logs = spyOnLogs();
    const linked = account();
    const host = device([SENT('wa-1'), { kind: 'timed_out' }]);
    const store = messages();
    const replies = new WhatsappReplyResolver(host, store, new WhatsappMessageMapper());

    await expect(replies.send(linked, TARGET, TWO_PARTS, null)).resolves.toBe(1);

    expect(store.recordBotSend).toHaveBeenCalledTimes(1);
    expect(logs.warn.mock.calls).toStrictEqual([
      [{ message: 'A WhatsApp reply was not sent', accountId: linked.id, outcome: 'timed_out' }],
    ]);
    expect(logs.error).not.toHaveBeenCalled();
  });

  it('warns once for a voice note the host refused, with its code and not the audio or the words', async () => {
    const logs = spyOnLogs();
    const linked = account();
    const host = device([{ kind: 'failed', code: 'WHATSAPP_004', detail: 'over budget' }]);
    const store = messages();
    const replies = new WhatsappReplyResolver(host, store, new WhatsappMessageMapper());

    await expect(replies.sendVoice(linked, TARGET, 'Done.', VOICE, 'bot-1')).resolves.toBe(0);

    expect(store.recordBotSend).not.toHaveBeenCalled();
    expect(logs.warn.mock.calls).toStrictEqual([
      [
        {
          message: 'A WhatsApp voice reply was not sent',
          accountId: linked.id,
          outcome: 'failed',
          code: 'WHATSAPP_004',
        },
      ],
    ]);
    expect(logs.error).not.toHaveBeenCalled();
  });

  it('warns once for a voice note whose answer timed out, and still counts it as gone', async () => {
    const logs = spyOnLogs();
    const linked = account();
    const replies = new WhatsappReplyResolver(
      device([{ kind: 'timed_out' }]),
      messages(),
      new WhatsappMessageMapper(),
    );

    await expect(replies.sendVoice(linked, TARGET, 'Done.', VOICE, 'bot-1')).resolves.toBe(1);

    expect(logs.warn.mock.calls).toStrictEqual([
      [
        {
          message: 'A WhatsApp voice reply was not sent',
          accountId: linked.id,
          outcome: 'timed_out',
        },
      ],
    ]);
  });

  it('logs nothing for a text reply or a voice note that went', async () => {
    const logs = spyOnLogs();
    const linked = account();
    const host = device([SENT('wa-1'), SENT('wa-2'), SENT('wa-3')]);
    const store = messages();
    const replies = new WhatsappReplyResolver(host, store, new WhatsappMessageMapper());

    await expect(replies.send(linked, TARGET, TWO_PARTS, 'bot-1')).resolves.toBe(2);
    await expect(replies.sendVoice(linked, TARGET, 'Done.', VOICE, 'bot-1')).resolves.toBe(1);

    expect(store.recordBotSend).toHaveBeenCalledTimes(3);
    expect(logs.log).not.toHaveBeenCalled();
    expect(logs.warn).not.toHaveBeenCalled();
    expect(logs.error).not.toHaveBeenCalled();
  });
});
