import { vi } from 'vitest';
import { queryBusFake } from '../../__tests__/nest-fakes.spec-support';
import { scopeResolverFake } from '../../__tests__/platform-fakes.spec-support';
import { fakeOf } from '../../__tests__/port-fake.spec-support';
import { WhatsappAnswerResolver } from '../application/whatsapp-answer.resolver';
import { WhatsappReplyResolver } from '../application/whatsapp-reply.resolver';
import { WhatsappMessageMapper } from '../whatsapp-message.mapper';
import {
  whatsappAccountRepositoryFake,
  whatsappChatGrantRepositoryFake,
  whatsappDeviceFake,
  whatsappMessageRepositoryFake,
} from './whatsapp-ports.spec-support';

/**
 * The whatsapp module's own collaborators as typed fakes. Each is the real class
 * over throwing dependencies, with every public method replaced by the spec's
 * answer; a method no answer was given for throws (`port-fake.spec-support.ts`).
 */

export function whatsappReplyResolverFake(answers: Partial<WhatsappReplyResolver> = {}) {
  const fake = fakeOf<WhatsappReplyResolver>('WhatsappReplyResolver');
  return fake.track(
    Object.assign(
      new WhatsappReplyResolver(
        whatsappDeviceFake(),
        whatsappMessageRepositoryFake(),
        new WhatsappMessageMapper(),
      ),
      {
        send: vi.fn(answers.send ?? fake.unexpected('send')),
        sendVoice: vi.fn(answers.sendVoice ?? fake.unexpected('sendVoice')),
      },
    ),
  );
}

export function whatsappAnswerResolverFake(answers: Partial<WhatsappAnswerResolver> = {}) {
  const fake = fakeOf<WhatsappAnswerResolver>('WhatsappAnswerResolver');
  return fake.track(
    Object.assign(
      new WhatsappAnswerResolver(
        queryBusFake(),
        scopeResolverFake(),
        whatsappReplyResolverFake(),
        whatsappChatGrantRepositoryFake(),
        whatsappAccountRepositoryFake(),
        whatsappMessageRepositoryFake(),
      ),
      {
        decide: vi.fn(answers.decide ?? fake.unexpected('decide')),
        owed: vi.fn(answers.owed ?? fake.unexpected('owed')),
        answer: vi.fn(answers.answer ?? fake.unexpected('answer')),
      },
    ),
  );
}
