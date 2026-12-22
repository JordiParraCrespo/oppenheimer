import { vi } from 'vitest';
import { fakeOf, type PortFake } from '../../__tests__/port-fake.spec-support';
import type { PolishLlmPort } from '../infrastructure/polish-llm.port';

/**
 * The voice module's ports as typed fakes: fresh per call, every method listed,
 * and a method no answer was given for throws (`port-fake.spec-support.ts`).
 */

export type PolishLlmFake = PortFake<PolishLlmPort>;

export function polishLlmFake(answers: Partial<PolishLlmPort> = {}): PolishLlmFake {
  const fake = fakeOf<PolishLlmPort>('PolishLlmPort');
  return fake.track({
    for: vi.fn(answers.for ?? fake.unexpected('for')),
  });
}
