import { vi } from 'vitest';
import { memoryCacheFake } from '../../__tests__/cache-fake.spec-support';
import { fakeOf } from '../../__tests__/port-fake.spec-support';
import { configStub } from '../../config/__tests__/config-stub';
import { AbilityFactory } from '../application/ability.factory';
import { GlobalRoleRegistry } from '../application/global-role.registry';
import { RoleGrantPolicy } from '../application/role-grant.policy';
import {
  authzVersionRepositoryFake,
  roleRepositoryFake,
  userRoleRepositoryFake,
} from './roles-ports.spec-support';

/**
 * The roles module's own collaborators as typed fakes. Each is the real class
 * over throwing dependencies, with every public method replaced by the spec's
 * answer; a method no answer was given for throws (`port-fake.spec-support.ts`).
 */

export function abilityFactoryFake(answers: Partial<AbilityFactory> = {}) {
  const fake = fakeOf<AbilityFactory>('AbilityFactory');
  return fake.track(
    Object.assign(
      new AbilityFactory(
        userRoleRepositoryFake(),
        authzVersionRepositoryFake(),
        new GlobalRoleRegistry(roleRepositoryFake()),
        memoryCacheFake(),
      ),
      {
        forRequest: vi.fn(answers.forRequest ?? fake.unexpected('forRequest')),
        roleIdsForRequest: vi.fn(answers.roleIdsForRequest ?? fake.unexpected('roleIdsForRequest')),
        permissionsForUser: vi.fn(
          answers.permissionsForUser ?? fake.unexpected('permissionsForUser'),
        ),
        createForUser: vi.fn(answers.createForUser ?? fake.unexpected('createForUser')),
      },
    ),
  );
}

export function roleGrantPolicyFake(answers: Partial<RoleGrantPolicy> = {}) {
  const fake = fakeOf<RoleGrantPolicy>('RoleGrantPolicy');
  return fake.track(
    Object.assign(new RoleGrantPolicy(abilityFactoryFake(), configStub()), {
      assertGrantable: vi.fn(answers.assertGrantable ?? fake.unexpected('assertGrantable')),
      assertCanModify: vi.fn(answers.assertCanModify ?? fake.unexpected('assertCanModify')),
      assertCanCreateGlobal: vi.fn(
        answers.assertCanCreateGlobal ?? fake.unexpected('assertCanCreateGlobal'),
      ),
    }),
  );
}
