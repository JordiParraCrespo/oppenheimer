import { vi } from 'vitest';
import { fakeOf, type PortFake } from '../../__tests__/port-fake.spec-support';
import type { ApiTokenRepositoryPort } from '../database/api-token.repository.port';
import type { OrganizationMembershipReaderPort } from '../database/organization-membership.repository.port';

/**
 * The api-tokens module's ports as typed fakes: fresh per call, every method listed,
 * and a method no answer was given for throws (`port-fake.spec-support.ts`).
 */

export type ApiTokenRepositoryFake = PortFake<ApiTokenRepositoryPort>;

export function apiTokenRepositoryFake(
  answers: Partial<ApiTokenRepositoryPort> = {},
): ApiTokenRepositoryFake {
  const fake = fakeOf<ApiTokenRepositoryPort>('ApiTokenRepositoryPort');
  return fake.track({
    findOneByHash: vi.fn(answers.findOneByHash ?? fake.unexpected('findOneByHash')),
    findByUserId: vi.fn(answers.findByUserId ?? fake.unexpected('findByUserId')),
    insertWithinLimit: vi.fn(answers.insertWithinLimit ?? fake.unexpected('insertWithinLimit')),
    touchLastUsedAt: vi.fn(answers.touchLastUsedAt ?? fake.unexpected('touchLastUsedAt')),
    revokeIssuedBefore: vi.fn(answers.revokeIssuedBefore ?? fake.unexpected('revokeIssuedBefore')),
    revokePinnedTo: vi.fn(answers.revokePinnedTo ?? fake.unexpected('revokePinnedTo')),
    revokeAllPinnedTo: vi.fn(answers.revokeAllPinnedTo ?? fake.unexpected('revokeAllPinnedTo')),
    revoke: vi.fn(answers.revoke ?? fake.unexpected('revoke')),
    findOneById: vi.fn(answers.findOneById ?? fake.unexpected('findOneById')),
    findPageForUser: vi.fn(answers.findPageForUser ?? fake.unexpected('findPageForUser')),
  });
}

export type OrganizationMembershipReaderFake = PortFake<OrganizationMembershipReaderPort>;

export function organizationMembershipReaderFake(
  answers: Partial<OrganizationMembershipReaderPort> = {},
): OrganizationMembershipReaderFake {
  const fake = fakeOf<OrganizationMembershipReaderPort>('OrganizationMembershipReaderPort');
  return fake.track({
    findOrganizationIdsForUser: vi.fn(
      answers.findOrganizationIdsForUser ?? fake.unexpected('findOrganizationIdsForUser'),
    ),
  });
}
