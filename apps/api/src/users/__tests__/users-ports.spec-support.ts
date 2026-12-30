import { ConfigService } from '@nestjs/config';
import { None } from 'oxide.ts';
import { vi } from 'vitest';
import { fakeOf, type PortFake } from '../../__tests__/port-fake.spec-support';
import { AccountChangePolicy } from '../application/account-change.policy';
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
