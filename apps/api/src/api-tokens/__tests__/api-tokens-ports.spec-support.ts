import { vi } from 'vitest';
import { fakeOf, type PortFake } from '../../__tests__/port-fake.spec-support';
import type { ApiTokenRepositoryPort } from '../database/api-token.repository.port';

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
    save: vi.fn(answers.save ?? fake.unexpected('save')),
    findOneById: vi.fn(answers.findOneById ?? fake.unexpected('findOneById')),
    delete: vi.fn(answers.delete ?? fake.unexpected('delete')),
    findPageForUser: vi.fn(answers.findPageForUser ?? fake.unexpected('findPageForUser')),
  });
}
