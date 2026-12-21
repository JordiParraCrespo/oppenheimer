/**
 * The launch spec carries the session's creator as its git author, read through
 * the users module's port; the relay dispatch spec covers the frame.
 */
import { None, Some } from 'oxide.ts';
import { describe, expect, expectTypeOf, it, type Mock, vi } from 'vitest';
import type { UserRepositoryPort } from '../../users/database/user.repository.port';
import { UserEntity } from '../../users/domain/user.entity';
import { Email } from '../../users/domain/value-objects/email.value-object';
import type { CloudTaskFactory } from '../application/cloud-task.factory';
import { SessionLaunchSpecFactory } from '../application/session-launch.factory';
import type { SessionLaunchCredentials } from '../application/session-launch-credentials.resolver';
import type { WorkSessionEntity } from '../domain/work-session.entity';

const session = {
  organizationId: '7d2e1c8f-3e4b-4a6c-9f0d-1b2c3d4e5f6a',
  createdByUserId: 'user-b',
  place: 'worktree',
  slug: 'bold-otter-3f9a7k',
  branch: 'oppenheimer/bold-otter-3f9a7k',
} as unknown as WorkSessionEntity;

/**
 * A `UserRepositoryPort` whose every method is a `vi.fn` of that method's own
 * signature, so a test steers answers and reads calls without a cast. The type
 * names every method of the port, so one added there does not compile here
 * until it is listed.
 */
type UserRepositoryFake = { [K in keyof UserRepositoryPort]: Mock<UserRepositoryPort[K]> };

/** A fresh fake for one test: a method it was not given throws, naming itself. */
function userRepositoryFake(answers: Partial<UserRepositoryPort> = {}): UserRepositoryFake {
  return {
    insert: vi.fn(answers.insert ?? unexpected('insert')),
    save: vi.fn(answers.save ?? unexpected('save')),
    findOneById: vi.fn(answers.findOneById ?? unexpected('findOneById')),
    delete: vi.fn(answers.delete ?? unexpected('delete')),
    findOneByEmail: vi.fn(answers.findOneByEmail ?? unexpected('findOneByEmail')),
    findUsers: vi.fn(answers.findUsers ?? unexpected('findUsers')),
  };
}

function unexpected(method: keyof UserRepositoryPort) {
  return (): never => {
    throw new Error(`UserRepositoryPort.${method} was called, and this test did not expect it`);
  };
}

function creator(): UserEntity {
  return UserEntity.create({
    id: 'user-b',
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
    { slugOf: vi.fn().mockResolvedValue('jordi'), isMember: vi.fn(), ownedBy: vi.fn() },
    { for: vi.fn().mockResolvedValue({}) } as unknown as SessionLaunchCredentials,
    { forLaunch: vi.fn().mockResolvedValue({}) } as unknown as CloudTaskFactory,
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

describe('userRepositoryFake', () => {
  it('builds a fake of its own for each call, so no test sees another’s calls or answers', async () => {
    const found = userRepositoryFake({ findOneById: async () => Some(creator()) });
    const absent = userRepositoryFake({ findOneById: async () => None });

    await factory(found).build(session);
    found.findOneById.mockResolvedValue(None);

    expect(absent.findOneById).not.toHaveBeenCalled();
    expect((await absent.findOneById('user-b')).isNone()).toBe(true);
    expect(
      (
        await userRepositoryFake({ findOneById: async () => Some(creator()) }).findOneById('user-b')
      ).isSome(),
    ).toBe(true);
  });

  it('carries every method of the port, and only those', () => {
    expectTypeOf<keyof UserRepositoryFake>().toEqualTypeOf<keyof UserRepositoryPort>();
    expectTypeOf(userRepositoryFake()).toExtend<UserRepositoryPort>();
    expect(Object.keys(userRepositoryFake()).sort()).toEqual(
      ['delete', 'findOneByEmail', 'findOneById', 'findUsers', 'insert', 'save'].sort(),
    );
  });
});
