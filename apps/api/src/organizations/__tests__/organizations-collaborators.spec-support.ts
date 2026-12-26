import { vi } from 'vitest';
import { fakeOf } from '../../__tests__/port-fake.spec-support';
import { sessionCacheFake } from '../../auth/__tests__/auth-ports.spec-support';
import {
  roleRepositoryFake,
  userRoleRepositoryFake,
} from '../../roles/__tests__/roles-ports.spec-support';
import { MembershipAccessPolicy } from '../application/membership-access.policy';
import { organizationAccessRepositoryFake } from './organizations-ports.spec-support';

/**
 * The organizations module's own collaborators as typed fakes. Each is the real class
 * over throwing dependencies, with every public method replaced by the spec's
 * answer; a method no answer was given for throws (`port-fake.spec-support.ts`).
 */

export function membershipAccessPolicyFake(answers: Partial<MembershipAccessPolicy> = {}) {
  const fake = fakeOf<MembershipAccessPolicy>('MembershipAccessPolicy');
  return fake.track(
    Object.assign(
      new MembershipAccessPolicy(
        roleRepositoryFake(),
        userRoleRepositoryFake(),
        organizationAccessRepositoryFake(),
        sessionCacheFake(),
      ),
      {
        admit: answers.admit ?? fake.unexpected('admit'),
        reassign: answers.reassign ?? fake.unexpected('reassign'),
        revoke: vi.fn(answers.revoke ?? fake.unexpected('revoke')),
      },
    ),
  );
}
