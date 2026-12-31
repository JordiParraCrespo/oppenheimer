import { vi } from 'vitest';
import { fakeOf, type PortFake } from '../../__tests__/port-fake.spec-support';
import type { TelegramDevicePort } from '../application/telegram-device.port';
import { type TelegramAccountRepositoryPort } from '../database/telegram-account.repository.port';
import type { TelegramMessageRepositoryPort } from '../database/telegram-message.repository.port';

/**
 * The telegram module's ports as typed fakes: fresh per call, every method listed,
 * and a method no answer was given for throws (`port-fake.spec-support.ts`).
 */

export type TelegramDeviceFake = PortFake<TelegramDevicePort>;

export function telegramDeviceFake(answers: Partial<TelegramDevicePort> = {}): TelegramDeviceFake {
  const fake = fakeOf<TelegramDevicePort>('TelegramDevicePort');
  return fake.track({
    reach: vi.fn(answers.reach ?? fake.unexpected('reach')),
    link: vi.fn(answers.link ?? fake.unexpected('link')),
    unlink: vi.fn(answers.unlink ?? fake.unexpected('unlink')),
    send: vi.fn(answers.send ?? fake.unexpected('send')),
  });
}

export type TelegramMessageRepositoryFake = PortFake<TelegramMessageRepositoryPort>;

export function telegramMessageRepositoryFake(
  answers: Partial<TelegramMessageRepositoryPort> = {},
): TelegramMessageRepositoryFake {
  const fake = fakeOf<TelegramMessageRepositoryPort>('TelegramMessageRepositoryPort');
  return fake.track({
    insertMany: vi.fn(answers.insertMany ?? fake.unexpected('insertMany')),
    chatsWrittenInSince: vi.fn(
      answers.chatsWrittenInSince ?? fake.unexpected('chatsWrittenInSince'),
    ),
    recordBotSend: vi.fn(answers.recordBotSend ?? fake.unexpected('recordBotSend')),
    pruneBefore: vi.fn(answers.pruneBefore ?? fake.unexpected('pruneBefore')),
    pruneBeyond: vi.fn(answers.pruneBeyond ?? fake.unexpected('pruneBeyond')),
    findChats: vi.fn(answers.findChats ?? fake.unexpected('findChats')),
    findChat: vi.fn(answers.findChat ?? fake.unexpected('findChat')),
    findInChat: vi.fn(answers.findInChat ?? fake.unexpected('findInChat')),
    search: vi.fn(answers.search ?? fake.unexpected('search')),
    findByExternalIds: vi.fn(answers.findByExternalIds ?? fake.unexpected('findByExternalIds')),
    claimBotSend: vi.fn(answers.claimBotSend ?? fake.unexpected('claimBotSend')),
    releaseBotSend: vi.fn(answers.releaseBotSend ?? fake.unexpected('releaseBotSend')),
  });
}

export type TelegramAccountRepositoryFake = PortFake<TelegramAccountRepositoryPort>;

export function telegramAccountRepositoryFake(
  answers: Partial<TelegramAccountRepositoryPort> = {},
): TelegramAccountRepositoryFake {
  const fake = fakeOf<TelegramAccountRepositoryPort>('TelegramAccountRepositoryPort');
  return fake.track({
    findAllOwn: vi.fn(answers.findAllOwn ?? fake.unexpected('findAllOwn')),
    findOwnById: vi.fn(answers.findOwnById ?? fake.unexpected('findOwnById')),
    findByHostForSystem: vi.fn(
      answers.findByHostForSystem ?? fake.unexpected('findByHostForSystem'),
    ),
    findByIdForSystem: vi.fn(answers.findByIdForSystem ?? fake.unexpected('findByIdForSystem')),
    insert: vi.fn(answers.insert ?? fake.unexpected('insert')),
    save: vi.fn(answers.save ?? fake.unexpected('save')),
    saveReconnect: vi.fn(answers.saveReconnect ?? fake.unexpected('saveReconnect')),
    saveAnswering: vi.fn(answers.saveAnswering ?? fake.unexpected('saveAnswering')),
    saveOwnerLink: vi.fn(answers.saveOwnerLink ?? fake.unexpected('saveOwnerLink')),
    delete: vi.fn(answers.delete ?? fake.unexpected('delete')),
    saveOwner: vi.fn(answers.saveOwner ?? fake.unexpected('saveOwner')),
  });
}
