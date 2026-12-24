import { vi } from 'vitest';
import { memoryCacheFake } from '../../__tests__/cache-fake.spec-support';
import { fakeOf } from '../../__tests__/port-fake.spec-support';
import { GoogleConnectStateResolver } from '../application/google-connect-state.resolver';

/**
 * The calendar module's own collaborators as typed fakes. Each is the real class
 * over throwing dependencies, with every public method replaced by the spec's
 * answer; a method no answer was given for throws (`port-fake.spec-support.ts`).
 */

export function googleConnectStateResolverFake(answers: Partial<GoogleConnectStateResolver> = {}) {
  const fake = fakeOf<GoogleConnectStateResolver>('GoogleConnectStateResolver');
  return fake.track(
    Object.assign(new GoogleConnectStateResolver(memoryCacheFake()), {
      mint: vi.fn(answers.mint ?? fake.unexpected('mint')),
      redeem: vi.fn(answers.redeem ?? fake.unexpected('redeem')),
    }),
  );
}
