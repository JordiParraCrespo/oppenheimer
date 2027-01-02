import { vi } from 'vitest';
import { fakeOf, type PortFake } from '../../__tests__/port-fake.spec-support';
import type { RedisPubSubPort } from '../infrastructure/redis-pub-sub.port';

/**
 * The redis module's port as a typed fake: fresh per call, every method listed,
 * and a method no answer was given for throws (`port-fake.spec-support.ts`).
 */

export type RedisPubSubFake = PortFake<RedisPubSubPort>;

export function redisPubSubFake(answers: Partial<RedisPubSubPort> = {}): RedisPubSubFake {
  const fake = fakeOf<RedisPubSubPort>('RedisPubSubPort');
  return fake.track({
    publish: vi.fn(answers.publish ?? fake.unexpected('publish')),
    subscribe: vi.fn(answers.subscribe ?? fake.unexpected('subscribe')),
  });
}
