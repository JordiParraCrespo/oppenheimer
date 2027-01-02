/**
 * The launch spec carries the session's creator as its git author, read through
 * the users module's port; the relay dispatch spec covers the frame.
 */

import { None, Some } from 'oxide.ts';
import { describe, expect, it, vi } from 'vitest';
import { testId } from '../../__tests__/ids.spec-support';
import { workspaceLookupFake } from '../../organizations/__tests__/organizations-ports.spec-support';
import { userRepositoryFake } from '../../users/__tests__/users-ports.spec-support';
import type { UserRepositoryPort } from '../../users/database/user.repository.port';
import { UserEntity } from '../../users/domain/user.entity';
import { Email } from '../../users/domain/value-objects/email.value-object';
import { CloudTaskFactory } from '../application/cloud/cloud-task.factory';
import { SessionLaunchSpecFactory } from '../application/launch/session-launch.factory';
import { storedSession } from './session-rows.spec-support';
import { sessionLaunchCredentialsFake } from './sessions-collaborators.spec-support';
import { cloudFilesFake } from './sessions-ports.spec-support';

const session = storedSession(testId('session-1'), {
  organizationId: testId('7d2e1c8f-3e4b-4a6c-9f0d-1b2c3d4e5f6a'),
  createdByUserId: testId('user-b'),
});

function creator(): UserEntity {
  return UserEntity.create({
    id: testId('user-b'),
    props: {
      email: new Email({ value: 'b@example.com' }),
      firstName: 'B',
      lastName: 'Person',
      phone: null,
      jobTitle: null,
      username: null,
      avatarUrl: null,
      role: 'user',
      isActive: true,
      emailVerified: true,
      banned: false,
      banExpires: null,
    },
  });
}

function factory(users: UserRepositoryPort): SessionLaunchSpecFactory {
  return new SessionLaunchSpecFactory(
    workspaceLookupFake({ slugOf: async () => 'jordi' }),
    sessionLaunchCredentialsFake({ for: vi.fn().mockResolvedValue({}) }),
    new CloudTaskFactory(cloudFilesFake()),
    users,
  );
}

describe('SessionLaunchSpecFactory', () => {
  // On a host several accounts paired, the creator's name is what tells one
  // account's commits from another's: every launch carries it.
  it("carries the session's creator as its git author", async () => {
    const users = userRepositoryFake({ findOneById: async () => Some(creator()) });

    const spec = await factory(users).build(session);

    expect(users.findOneById).toHaveBeenCalledExactlyOnceWith('user-b');
    expect(spec.gitAuthor).toEqual({ name: 'B Person', email: 'b@example.com' });
  });

  it('carries none for a creator it cannot find, leaving the host its own git', async () => {
    const users = userRepositoryFake({ findOneById: async () => None });

    const spec = await factory(users).build(session);

    expect(users.findOneById).toHaveBeenCalledExactlyOnceWith('user-b');
    expect(spec.gitAuthor).toBeUndefined();
  });

  it('fails the launch rather than read a user some other way', async () => {
    // The factory's only read of the users port is by the creator's id; a
    // lookup by email or a list would answer `undefined` from a looser double.
    const users = userRepositoryFake();

    await expect(factory(users).build(session)).rejects.toThrow(
      'UserRepositoryPort.findOneById was called, and this test did not expect it',
    );
    expect(users.findOneByEmail).not.toHaveBeenCalled();
    expect(users.findUsers).not.toHaveBeenCalled();
  });
});
