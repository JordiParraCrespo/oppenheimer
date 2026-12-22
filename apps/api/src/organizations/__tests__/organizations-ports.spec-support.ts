import { vi } from 'vitest';
import { fakeOf, type PortFake } from '../../__tests__/port-fake.spec-support';
import type { WorkspaceLookupPort } from '../application/workspace-lookup.port';
import type { OrganizationAccessRepositoryPort } from '../database/organization-access.repository.port';

/**
 * The organizations module's ports as typed fakes: fresh per call, every method listed,
 * and a method no answer was given for throws (`port-fake.spec-support.ts`).
 */

export type WorkspaceLookupFake = PortFake<WorkspaceLookupPort>;

export function workspaceLookupFake(
  answers: Partial<WorkspaceLookupPort> = {},
): WorkspaceLookupFake {
  const fake = fakeOf<WorkspaceLookupPort>('WorkspaceLookupPort');
  return fake.track({
    slugOf: vi.fn(answers.slugOf ?? fake.unexpected('slugOf')),
    isMember: vi.fn(answers.isMember ?? fake.unexpected('isMember')),
    ownedBy: vi.fn(answers.ownedBy ?? fake.unexpected('ownedBy')),
    ownerOf: vi.fn(answers.ownerOf ?? fake.unexpected('ownerOf')),
  });
}

export type OrganizationAccessRepositoryFake = PortFake<OrganizationAccessRepositoryPort>;

export function organizationAccessRepositoryFake(
  answers: Partial<OrganizationAccessRepositoryPort> = {},
): OrganizationAccessRepositoryFake {
  const fake = fakeOf<OrganizationAccessRepositoryPort>('OrganizationAccessRepositoryPort');
  return fake.track({
    revokeFor: vi.fn(answers.revokeFor ?? fake.unexpected('revokeFor')),
  });
}
