import { vi } from 'vitest';
import { fakeOf, type PortFake } from '../../__tests__/port-fake.spec-support';
import type { WhatsappDevicePort } from '../application/whatsapp-device.port';
import type { WhatsappAccountRepositoryPort } from '../database/whatsapp-account.repository.port';
import type { WhatsappChatGrantRepositoryPort } from '../database/whatsapp-chat-grant.repository.port';
import type { WhatsappChatRouteRepositoryPort } from '../database/whatsapp-chat-route.repository.port';
import type { WhatsappKnownChatRepositoryPort } from '../database/whatsapp-known-chat.repository.port';
import type { WhatsappMessageRepositoryPort } from '../database/whatsapp-message.repository.port';
import type { VoiceNoteDecoderPort } from '../infrastructure/voice-note-decoder.port';

/**
 * The whatsapp module's ports as typed fakes: fresh per call, every method listed,
 * and a method no answer was given for throws (`port-fake.spec-support.ts`).
 */

export type WhatsappAccountRepositoryFake = PortFake<WhatsappAccountRepositoryPort>;

export function whatsappAccountRepositoryFake(
  answers: Partial<WhatsappAccountRepositoryPort> = {},
): WhatsappAccountRepositoryFake {
  const fake = fakeOf<WhatsappAccountRepositoryPort>('WhatsappAccountRepositoryPort');
  return fake.track({
    findAllOwn: vi.fn(answers.findAllOwn ?? fake.unexpected('findAllOwn')),
    findOwnById: vi.fn(answers.findOwnById ?? fake.unexpected('findOwnById')),
    findByHostForSystem: vi.fn(
      answers.findByHostForSystem ?? fake.unexpected('findByHostForSystem'),
    ),
    findByIdForSystem: vi.fn(answers.findByIdForSystem ?? fake.unexpected('findByIdForSystem')),
    insert: vi.fn(answers.insert ?? fake.unexpected('insert')),
    save: vi.fn(answers.save ?? fake.unexpected('save')),
    saveRepair: vi.fn(answers.saveRepair ?? fake.unexpected('saveRepair')),
    saveAnswering: vi.fn(answers.saveAnswering ?? fake.unexpected('saveAnswering')),
    saveOwnerCode: vi.fn(answers.saveOwnerCode ?? fake.unexpected('saveOwnerCode')),
    saveOwnerMoved: vi.fn(answers.saveOwnerMoved ?? fake.unexpected('saveOwnerMoved')),
    saveOwnerTold: vi.fn(answers.saveOwnerTold ?? fake.unexpected('saveOwnerTold')),
    saveOwnerTrusted: vi.fn(answers.saveOwnerTrusted ?? fake.unexpected('saveOwnerTrusted')),
    saveOwner: vi.fn(answers.saveOwner ?? fake.unexpected('saveOwner')),
    delete: vi.fn(answers.delete ?? fake.unexpected('delete')),
  });
}

export type WhatsappMessageRepositoryFake = PortFake<WhatsappMessageRepositoryPort>;

export function whatsappMessageRepositoryFake(
  answers: Partial<WhatsappMessageRepositoryPort> = {},
): WhatsappMessageRepositoryFake {
  const fake = fakeOf<WhatsappMessageRepositoryPort>('WhatsappMessageRepositoryPort');
  return fake.track({
    insertMany: vi.fn(answers.insertMany ?? fake.unexpected('insertMany')),
    recordBotSend: vi.fn(answers.recordBotSend ?? fake.unexpected('recordBotSend')),
    pruneBefore: vi.fn(answers.pruneBefore ?? fake.unexpected('pruneBefore')),
    pruneBeyond: vi.fn(answers.pruneBeyond ?? fake.unexpected('pruneBeyond')),
    findChats: vi.fn(answers.findChats ?? fake.unexpected('findChats')),
    findInChat: vi.fn(answers.findInChat ?? fake.unexpected('findInChat')),
    search: vi.fn(answers.search ?? fake.unexpected('search')),
    findByExternalIds: vi.fn(answers.findByExternalIds ?? fake.unexpected('findByExternalIds')),
    findById: vi.fn(answers.findById ?? fake.unexpected('findById')),
    saveTranscript: vi.fn(answers.saveTranscript ?? fake.unexpected('saveTranscript')),
    findSwitchedBot: vi.fn(answers.findSwitchedBot ?? fake.unexpected('findSwitchedBot')),
    findStored: vi.fn(answers.findStored ?? fake.unexpected('findStored')),
    findUnanswered: vi.fn(answers.findUnanswered ?? fake.unexpected('findUnanswered')),
    claimBotSend: vi.fn(answers.claimBotSend ?? fake.unexpected('claimBotSend')),
    releaseBotSend: vi.fn(answers.releaseBotSend ?? fake.unexpected('releaseBotSend')),
  });
}

export type WhatsappChatGrantRepositoryFake = PortFake<WhatsappChatGrantRepositoryPort>;

export function whatsappChatGrantRepositoryFake(
  answers: Partial<WhatsappChatGrantRepositoryPort> = {},
): WhatsappChatGrantRepositoryFake {
  const fake = fakeOf<WhatsappChatGrantRepositoryPort>('WhatsappChatGrantRepositoryPort');
  return fake.track({
    findAll: vi.fn(answers.findAll ?? fake.unexpected('findAll')),
    findById: vi.fn(answers.findById ?? fake.unexpected('findById')),
    findByChat: vi.fn(answers.findByChat ?? fake.unexpected('findByChat')),
    insert: vi.fn(answers.insert ?? fake.unexpected('insert')),
    save: vi.fn(answers.save ?? fake.unexpected('save')),
    delete: vi.fn(answers.delete ?? fake.unexpected('delete')),
    route: vi.fn(answers.route ?? fake.unexpected('route')),
  });
}

export type WhatsappChatRouteRepositoryFake = PortFake<WhatsappChatRouteRepositoryPort>;

export function whatsappChatRouteRepositoryFake(
  answers: Partial<WhatsappChatRouteRepositoryPort> = {},
): WhatsappChatRouteRepositoryFake {
  const fake = fakeOf<WhatsappChatRouteRepositoryPort>('WhatsappChatRouteRepositoryPort');
  return fake.track({
    findPage: vi.fn(answers.findPage ?? fake.unexpected('findPage')),
    findByIds: vi.fn(answers.findByIds ?? fake.unexpected('findByIds')),
  });
}

export type WhatsappDeviceFake = PortFake<WhatsappDevicePort>;

export function whatsappDeviceFake(answers: Partial<WhatsappDevicePort> = {}): WhatsappDeviceFake {
  const fake = fakeOf<WhatsappDevicePort>('WhatsappDevicePort');
  return fake.track({
    reach: vi.fn(answers.reach ?? fake.unexpected('reach')),
    link: vi.fn(answers.link ?? fake.unexpected('link')),
    unlink: vi.fn(answers.unlink ?? fake.unexpected('unlink')),
    send: vi.fn(answers.send ?? fake.unexpected('send')),
    sendVoice: vi.fn(answers.sendVoice ?? fake.unexpected('sendVoice')),
    react: vi.fn(answers.react ?? fake.unexpected('react')),
    voiceNote: vi.fn(answers.voiceNote ?? fake.unexpected('voiceNote')),
    image: vi.fn(answers.image ?? fake.unexpected('image')),
  });
}

export type WhatsappKnownChatRepositoryFake = PortFake<WhatsappKnownChatRepositoryPort>;

export function whatsappKnownChatRepositoryFake(
  answers: Partial<WhatsappKnownChatRepositoryPort> = {},
): WhatsappKnownChatRepositoryFake {
  const fake = fakeOf<WhatsappKnownChatRepositoryPort>('WhatsappKnownChatRepositoryPort');
  return fake.track({
    findAll: vi.fn(answers.findAll ?? fake.unexpected('findAll')),
    record: vi.fn(answers.record ?? fake.unexpected('record')),
  });
}

export type VoiceNoteDecoderFake = PortFake<VoiceNoteDecoderPort>;

export function voiceNoteDecoderFake(
  answers: Partial<VoiceNoteDecoderPort> = {},
): VoiceNoteDecoderFake {
  const fake = fakeOf<VoiceNoteDecoderPort>('VoiceNoteDecoderPort');
  return fake.track({
    toWav: vi.fn(answers.toWav ?? fake.unexpected('toWav')),
  });
}
