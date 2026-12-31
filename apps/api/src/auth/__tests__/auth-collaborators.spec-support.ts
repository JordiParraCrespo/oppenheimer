import { systemClock } from '@oppenheimer/backend-core';
import { vi } from 'vitest';
import { memoryCacheFake } from '../../__tests__/cache-fake.spec-support';
import { fakeOf } from '../../__tests__/port-fake.spec-support';
import { DelegatedSessionAdapter } from '../infrastructure/delegated-session.adapter';

/**
 * The auth module's own collaborators as typed fakes. Each is the real class
 * over throwing dependencies, with every public method replaced by the spec's
 * answer; a method no answer was given for throws (`port-fake.spec-support.ts`).
 */

export function delegatedSessionAdapterFake(answers: Partial<DelegatedSessionAdapter> = {}) {
  const fake = fakeOf<DelegatedSessionAdapter>('DelegatedSessionAdapter');
  return fake.track(
    Object.assign(new DelegatedSessionAdapter(memoryCacheFake(), systemClock), {
      resolveSessionToken: vi.fn(
        answers.resolveSessionToken ?? fake.unexpected('resolveSessionToken'),
      ),
      invalidate: vi.fn(answers.invalidate ?? fake.unexpected('invalidate')),
      invalidateForUser: vi.fn(answers.invalidateForUser ?? fake.unexpected('invalidateForUser')),
    }),
  );
}
