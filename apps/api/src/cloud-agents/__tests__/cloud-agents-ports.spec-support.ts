import { vi } from 'vitest';
import { fakeOf, type PortFake } from '../../__tests__/port-fake.spec-support';
import type { CloudAgentCredentialRepositoryPort } from '../database/cloud-agent-credential.repository.port';

/**
 * The cloud-agents module's ports as typed fakes: fresh per call, every method listed,
 * and a method no answer was given for throws (`port-fake.spec-support.ts`).
 */

export type CloudAgentCredentialRepositoryFake = PortFake<CloudAgentCredentialRepositoryPort>;

export function cloudAgentCredentialRepositoryFake(
  answers: Partial<CloudAgentCredentialRepositoryPort> = {},
): CloudAgentCredentialRepositoryFake {
  const fake = fakeOf<CloudAgentCredentialRepositoryPort>('CloudAgentCredentialRepositoryPort');
  return fake.track({
    findAllOwn: vi.fn(answers.findAllOwn ?? fake.unexpected('findAllOwn')),
    findFor: vi.fn(answers.findFor ?? fake.unexpected('findFor')),
    put: vi.fn(answers.put ?? fake.unexpected('put')),
    deleteOwn: vi.fn(answers.deleteOwn ?? fake.unexpected('deleteOwn')),
  });
}
