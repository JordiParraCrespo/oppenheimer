import { vi } from 'vitest';
import { fakeOf, type PortFake } from '../../__tests__/port-fake.spec-support';
import type { LinkRegistryPort } from '../application/link-registry.port';
import type { LinkRepliesPort } from '../application/link-replies.port';

/**
 * The links module's ports as typed fakes: fresh per call, every method listed,
 * and a method no answer was given for throws (`port-fake.spec-support.ts`).
 */

export type LinkRegistryFake = PortFake<LinkRegistryPort>;

export function linkRegistryFake(answers: Partial<LinkRegistryPort> = {}): LinkRegistryFake {
  const fake = fakeOf<LinkRegistryPort>('LinkRegistryPort');
  return fake.track({
    register: vi.fn(answers.register ?? fake.unexpected('register')),
    unregister: vi.fn(answers.unregister ?? fake.unexpected('unregister')),
    find: vi.fn(answers.find ?? fake.unexpected('find')),
    nextEpoch: vi.fn(answers.nextEpoch ?? fake.unexpected('nextEpoch')),
  });
}

export type LinkRepliesFake = PortFake<LinkRepliesPort>;

export function linkRepliesFake(answers: Partial<LinkRepliesPort> = {}): LinkRepliesFake {
  const fake = fakeOf<LinkRepliesPort>('LinkRepliesPort');
  return fake.track({
    expect: vi.fn(answers.expect ?? fake.unexpected('expect')),
    settle: vi.fn(answers.settle ?? fake.unexpected('settle')),
  });
}
