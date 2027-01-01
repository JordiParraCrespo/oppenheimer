import { ConfigService } from '@nestjs/config';
import { None } from 'oxide.ts';
import { vi } from 'vitest';
import { fakeOf, type PortFake } from '../../__tests__/port-fake.spec-support';
import { AccountChangePolicy } from '../application/account-change.policy';
import type { AccountChangePort } from '../application/account-change.port';
import type { AccountErasurePort, AccountHoldPort } from '../application/account-erasure.port';
import type { AccountSessionsPort } from '../application/account-sessions.port';
import type { UserLookupPort } from '../application/user-lookup.port';
import type { UserRepositoryPort } from '../database/user.repository.port';

/**
 * The users module's ports as typed fakes: fresh per call, every method listed,
 * and a method no answer was given for throws (`port-fake.spec-support.ts`).
 */

export type UserRepositoryFake = PortFake<UserRepositoryPort>;

export function userRepositoryFake(answers: Partial<UserRepositoryPort> = {}): UserRepositoryFake {
  const fake = fakeOf<UserRepositoryPort>('UserRepositoryPort');
  return fake.track({
    findOneByEmail: vi.fn(answers.findOneByEmail ?? fake.unexpected('findOneByEmail')),
    findUsers: vi.fn(answers.findUsers ?? fake.unexpected('findUsers')),
    insert: vi.fn(answers.insert ?? fake.unexpected('insert')),
    edit: vi.fn(answers.edit ?? fake.unexpected('edit')),
    findOneById: vi.fn(answers.findOneById ?? fake.unexpected('findOneById')),
    delete: vi.fn(answers.delete ?? fake.unexpected('delete')),
  });
}

/** The real policy, asked by commands that name no actor: it refuses nothing. */
export function accountChangePolicyFake(): AccountChangePolicy {
  return new AccountChangePolicy({ findOneById: async () => None }, new ConfigService());
}

export type AccountChangeFake = PortFake<AccountChangePort>;

export function accountChangeFake(answers: Partial<AccountChangePort> = {}): AccountChangeFake {
  const fake = fakeOf<AccountChangePort>('AccountChangePort');
  return fake.track({
    assertMayChange: vi.fn(answers.assertMayChange ?? fake.unexpected('assertMayChange')),
  });
}

export type AccountErasureFake = PortFake<AccountErasurePort, 'step'>;

export function accountErasureFake(answers: Partial<AccountErasurePort> = {}): AccountErasureFake {
  const fake = fakeOf<AccountErasurePort>('AccountErasurePort');
  return fake.track({
    step: answers.step ?? 'workspace',
    eraseFor: vi.fn(answers.eraseFor ?? fake.unexpected('eraseFor')),
  });
}

export type AccountHoldFake = PortFake<AccountHoldPort>;

export function accountHoldFake(answers: Partial<AccountHoldPort> = {}): AccountHoldFake {
  const fake = fakeOf<AccountHoldPort>('AccountHoldPort');
  return fake.track({
    holdsAccount: vi.fn(answers.holdsAccount ?? fake.unexpected('holdsAccount')),
  });
}

export type AccountSessionsFake = PortFake<AccountSessionsPort>;

export function accountSessionsFake(
  answers: Partial<AccountSessionsPort> = {},
): AccountSessionsFake {
  const fake = fakeOf<AccountSessionsPort>('AccountSessionsPort');
  return fake.track({
    revokeAll: vi.fn(answers.revokeAll ?? fake.unexpected('revokeAll')),
  });
}

export type UserLookupFake = PortFake<UserLookupPort>;

export function userLookupFake(answers: Partial<UserLookupPort> = {}): UserLookupFake {
  const fake = fakeOf<UserLookupPort>('UserLookupPort');
  return fake.track({
    findOneById: vi.fn(answers.findOneById ?? fake.unexpected('findOneById')),
  });
}
