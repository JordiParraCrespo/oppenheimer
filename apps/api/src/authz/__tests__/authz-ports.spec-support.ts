import { vi } from 'vitest';
import { fakeOf, type PortFake } from '../../__tests__/port-fake.spec-support';
import type { AccessGrantRepositoryPort } from '../database/access-grant.repository.port';

/**
 * The authz module's ports as typed fakes: fresh per call, every method listed,
 * and a method no answer was given for throws (`port-fake.spec-support.ts`).
 */

export type AccessGrantRepositoryFake = PortFake<AccessGrantRepositoryPort>;

export function accessGrantRepositoryFake(
  answers: Partial<AccessGrantRepositoryPort> = {},
): AccessGrantRepositoryFake {
  const fake = fakeOf<AccessGrantRepositoryPort>('AccessGrantRepositoryPort');
  return fake.track({
    insert: vi.fn(answers.insert ?? fake.unexpected('insert')),
    findOneInOrganization: vi.fn(
      answers.findOneInOrganization ?? fake.unexpected('findOneInOrganization'),
    ),
    findPageInOrganization: vi.fn(
      answers.findPageInOrganization ?? fake.unexpected('findPageInOrganization'),
    ),
    delete: vi.fn(answers.delete ?? fake.unexpected('delete')),
    findActiveForPrincipals: vi.fn(
      answers.findActiveForPrincipals ?? fake.unexpected('findActiveForPrincipals'),
    ),
  });
}
