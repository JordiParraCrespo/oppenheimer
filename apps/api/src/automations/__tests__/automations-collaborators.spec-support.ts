import { vi } from 'vitest';
import { scopeResolverFake } from '../../__tests__/platform-fakes.spec-support';
import { fakeOf } from '../../__tests__/port-fake.spec-support';
import { workspaceLookupFake } from '../../organizations/__tests__/organizations-ports.spec-support';
import { OwnerScopeResolver } from '../application/runs/owner-scope.resolver';

/**
 * The automations module's own collaborators as typed fakes. Each is the real class
 * over throwing dependencies, with every public method replaced by the spec's
 * answer; a method no answer was given for throws (`port-fake.spec-support.ts`).
 */

export function ownerScopeResolverFake(answers: Partial<OwnerScopeResolver> = {}) {
  const fake = fakeOf<OwnerScopeResolver>('OwnerScopeResolver');
  return fake.track(
    Object.assign(new OwnerScopeResolver(scopeResolverFake(), workspaceLookupFake()), {
      resolve: vi.fn(answers.resolve ?? fake.unexpected('resolve')),
    }),
  );
}
