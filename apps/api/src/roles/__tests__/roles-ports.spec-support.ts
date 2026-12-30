import { vi } from 'vitest';
import { fakeOf, type PortFake } from '../../__tests__/port-fake.spec-support';
import type { AuthzVersionRepositoryPort } from '../database/authz-version.repository.port';
import type { RoleRepositoryPort } from '../database/role.repository.port';
import type { UserRoleRepositoryPort } from '../database/user-role.repository.port';

/**
 * The roles module's ports as typed fakes: fresh per call, every method listed,
 * and a method no answer was given for throws (`port-fake.spec-support.ts`).
 */

export type UserRoleRepositoryFake = PortFake<UserRoleRepositoryPort>;

export function userRoleRepositoryFake(
  answers: Partial<UserRoleRepositoryPort> = {},
): UserRoleRepositoryFake {
  const fake = fakeOf<UserRoleRepositoryPort>('UserRoleRepositoryPort');
  return fake.track({
    findRoleIdsForUser: vi.fn(answers.findRoleIdsForUser ?? fake.unexpected('findRoleIdsForUser')),
    findScopedRoleIds: vi.fn(answers.findScopedRoleIds ?? fake.unexpected('findScopedRoleIds')),
    findRolesForUser: vi.fn(answers.findRolesForUser ?? fake.unexpected('findRolesForUser')),
    setRolesForUser: vi.fn(answers.setRolesForUser ?? fake.unexpected('setRolesForUser')),
    replaceMembershipRole: vi.fn(
      answers.replaceMembershipRole ?? fake.unexpected('replaceMembershipRole'),
    ),
    assignRoleToUser: vi.fn(answers.assignRoleToUser ?? fake.unexpected('assignRoleToUser')),
    findRolesPageForUser: vi.fn(
      answers.findRolesPageForUser ?? fake.unexpected('findRolesPageForUser'),
    ),
  });
}

export type AuthzVersionRepositoryFake = PortFake<AuthzVersionRepositoryPort>;

export function authzVersionRepositoryFake(
  answers: Partial<AuthzVersionRepositoryPort> = {},
): AuthzVersionRepositoryFake {
  const fake = fakeOf<AuthzVersionRepositoryPort>('AuthzVersionRepositoryPort');
  return fake.track({
    read: vi.fn(answers.read ?? fake.unexpected('read')),
  });
}

export type RoleRepositoryFake = PortFake<RoleRepositoryPort>;

export function roleRepositoryFake(answers: Partial<RoleRepositoryPort> = {}): RoleRepositoryFake {
  const fake = fakeOf<RoleRepositoryPort>('RoleRepositoryPort');
  return fake.track({
    findOneById: vi.fn(answers.findOneById ?? fake.unexpected('findOneById')),
    findOneByName: vi.fn(answers.findOneByName ?? fake.unexpected('findOneByName')),
    findByIds: vi.fn(answers.findByIds ?? fake.unexpected('findByIds')),
    findGlobal: vi.fn(answers.findGlobal ?? fake.unexpected('findGlobal')),
    findRoles: vi.fn(answers.findRoles ?? fake.unexpected('findRoles')),
    insert: vi.fn(answers.insert ?? fake.unexpected('insert')),
    edit: vi.fn(answers.edit ?? fake.unexpected('edit')),
    delete: vi.fn(answers.delete ?? fake.unexpected('delete')),
  });
}
