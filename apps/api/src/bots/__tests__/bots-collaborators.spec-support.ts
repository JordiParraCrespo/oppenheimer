import { vi } from 'vitest';
import { memoryCacheFake } from '../../__tests__/cache-fake.spec-support';
import { fakeOf } from '../../__tests__/port-fake.spec-support';
import { BotLookupResolver } from '../application/bot-lookup.resolver';
import { ChatgptCredentialResolver } from '../application/model-access/chatgpt-credential.resolver';
import { ChatgptSignInMapper } from '../chatgpt-sign-in.mapper';
import {
  botRepositoryFake,
  chatgptAuthFake,
  modelProviderCredentialRepositoryFake,
  providerKeySealerFake,
} from './bots-ports.spec-support';

/**
 * The bots module's own collaborators as typed fakes. Each is the real class
 * over throwing dependencies, with every public method replaced by the spec's
 * answer; a method no answer was given for throws (`port-fake.spec-support.ts`).
 */

export function botLookupResolverFake(answers: Partial<BotLookupResolver> = {}) {
  const fake = fakeOf<BotLookupResolver>('BotLookupResolver');
  return fake.track(
    Object.assign(new BotLookupResolver(botRepositoryFake()), {
      bot: vi.fn(answers.bot ?? fake.unexpected('bot')),
      documentName: vi.fn(answers.documentName ?? fake.unexpected('documentName')),
    }),
  );
}

export function chatgptCredentialResolverFake(answers: Partial<ChatgptCredentialResolver> = {}) {
  const fake = fakeOf<ChatgptCredentialResolver>('ChatgptCredentialResolver');
  return fake.track(
    Object.assign(
      new ChatgptCredentialResolver(
        chatgptAuthFake(),
        providerKeySealerFake(),
        modelProviderCredentialRepositoryFake(),
        new ChatgptSignInMapper(),
        memoryCacheFake(),
      ),
      {
        connect: vi.fn(answers.connect ?? fake.unexpected('connect')),
        turnCredential: vi.fn(answers.turnCredential ?? fake.unexpected('turnCredential')),
      },
    ),
  );
}
