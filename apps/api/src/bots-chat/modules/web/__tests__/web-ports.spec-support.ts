import { vi } from 'vitest';
import { fakeOf, type PortFake } from '../../../../__tests__/port-fake.spec-support';
import type { WebPagePort } from '../infrastructure/web-page.port';

/**
 * The web module's ports as typed fakes: fresh per call, every method listed,
 * and a method no answer was given for throws (`port-fake.spec-support.ts`).
 */

export type WebPageFake = PortFake<WebPagePort>;

export function webPageFake(answers: Partial<WebPagePort> = {}): WebPageFake {
  const fake = fakeOf<WebPagePort>('WebPagePort');
  return fake.track({
    fetch: vi.fn(answers.fetch ?? fake.unexpected('fetch')),
    fetchImage: vi.fn(answers.fetchImage ?? fake.unexpected('fetchImage')),
  });
}
