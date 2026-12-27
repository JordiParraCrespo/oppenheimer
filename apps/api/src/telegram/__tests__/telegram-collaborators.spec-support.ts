import { vi } from 'vitest';
import { fakeOf } from '../../__tests__/port-fake.spec-support';
import { TelegramAnswerResolver } from '../application/telegram-answer.resolver';
import { TelegramReplyResolver } from '../application/telegram-reply.resolver';
import { TelegramMessageMapper } from '../telegram-message.mapper';
import {
  telegramAccountRepositoryFake,
  telegramDeviceFake,
  telegramMessageRepositoryFake,
} from './telegram-ports.spec-support';

/**
 * The telegram module's own collaborators as typed fakes. Each is the real class
 * over throwing dependencies, with every public method replaced by the spec's
 * answer; a method no answer was given for throws (`port-fake.spec-support.ts`).
 */

export function telegramReplyResolverFake(answers: Partial<TelegramReplyResolver> = {}) {
  const fake = fakeOf<TelegramReplyResolver>('TelegramReplyResolver');
  return fake.track(
    Object.assign(
      new TelegramReplyResolver(
        telegramDeviceFake(),
        telegramMessageRepositoryFake(),
        new TelegramMessageMapper(),
      ),
      {
        send: vi.fn(answers.send ?? fake.unexpected('send')),
      },
    ),
  );
}

export function telegramAnswerResolverFake(answers: Partial<TelegramAnswerResolver> = {}) {
  const fake = fakeOf<TelegramAnswerResolver>('TelegramAnswerResolver');
  return fake.track(
    Object.assign(
      new TelegramAnswerResolver(
        telegramAccountRepositoryFake(),
        telegramMessageRepositoryFake(),
        telegramReplyResolverFake(),
      ),
      {
        decide: vi.fn(answers.decide ?? fake.unexpected('decide')),
        answer: vi.fn(answers.answer ?? fake.unexpected('answer')),
        quoted: vi.fn(answers.quoted ?? fake.unexpected('quoted')),
      },
    ),
  );
}
