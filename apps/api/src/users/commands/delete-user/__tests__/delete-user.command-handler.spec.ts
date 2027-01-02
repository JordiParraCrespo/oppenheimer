import { None, Some } from 'oxide.ts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import {
  type SessionCacheFake,
  sessionCacheFake,
} from '../../../../auth/__tests__/auth-ports.spec-support';
import {
  accountChangePolicyFake,
  accountErasureFake,
  accountHoldFake,
  userRepositoryFake,
} from '../../../__tests__/users-ports.spec-support';
import type { AccountErasureStep } from '../../../application/account-erasure.port';
import { AccountErasureRegistry } from '../../../application/account-erasure.registry';
import type { UserRepositoryPort } from '../../../database/user.repository.port';
import { UserEntity } from '../../../domain/user.entity';
import { UserErrors } from '../../../domain/user.errors';
import { Email } from '../../../domain/value-objects/email.value-object';
import { DeleteUserCommand } from '../delete-user.command';
import { DeleteUserCommandHandler } from '../delete-user.command-handler';

function makeUser(): UserEntity {
  return UserEntity.create({
    id: testId('user-uuid'),
    props: {
      email: new Email({ value: 'test@example.com' }),
      firstName: 'Test',
      lastName: 'User',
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

describe('DeleteUserCommandHandler', () => {
  let service: DeleteUserCommandHandler;
  let repo: Pick<UserRepositoryPort, 'findOneById' | 'delete'>;
  let calls: string[];
  let sessionCache: SessionCacheFake;
  let held: boolean;

  const contribution = (step: AccountErasureStep) =>
    accountErasureFake({
      step,
      eraseFor: async () => {
        calls.push(step);
      },
    });

  beforeEach(() => {
    calls = [];
    held = false;
    repo = {
      findOneById: vi.fn().mockResolvedValue(Some(makeUser())),
      delete: vi.fn(async () => {
        calls.push('user');
        return true;
      }),
    };
    const registry = new AccountErasureRegistry();
    // Registered out of order on purpose: the registry, not boot order, decides.
    registry.registerAll([
      contribution('workspace'),
      contribution('sessions'),
      contribution('hosts'),
      contribution('projects'),
    ]);
    registry.registerHolds([accountHoldFake({ holdsAccount: async () => held })]);
    sessionCache = sessionCacheFake({
      evictUser: async () => {
        calls.push('evict');
      },
    });
    service = new DeleteUserCommandHandler(
      userRepositoryFake(repo),
      registry,
      sessionCache,
      accountChangePolicyFake(),
    );
  });

  it('erases what the account holds in step order, then the user', async () => {
    await service.execute(new DeleteUserCommand({ userId: testId('user-uuid') }));

    // The cascade removes the session rows but not Better Auth's cached copies,
    // which would keep the deleted account's cookie working: evict before and after.
    expect(calls).toEqual(['evict', 'hosts', 'sessions', 'projects', 'workspace', 'user', 'evict']);
    expect(sessionCache.evictUser).toHaveBeenCalledWith('user-uuid');
  });

  it('deletes nothing when the cached sessions cannot be evicted', async () => {
    sessionCache.evictUser.mockRejectedValueOnce(new Error('redis down'));

    await expect(
      service.execute(new DeleteUserCommand({ userId: testId('user-uuid') })),
    ).rejects.toThrow('redis down');
    expect(repo.delete).not.toHaveBeenCalled();
  });

  it('deletes the user and raises the deletion event on the aggregate', async () => {
    await service.execute(new DeleteUserCommand({ userId: testId('user-uuid') }));

    const deleted = vi.mocked(repo.delete).mock.calls[0][0] as UserEntity;
    expect(deleted.domainEvents).toHaveLength(1);
    expect(deleted.domainEvents[0]).toMatchObject({ email: 'test@example.com' });
  });

  it('accepts the account’s own email as confirmation, in any case', async () => {
    await service.execute(
      new DeleteUserCommand({ userId: testId('user-uuid'), confirmation: ' TEST@example.com ' }),
    );

    expect(repo.delete).toHaveBeenCalled();
  });

  it('refuses any other confirmation, and erases nothing', async () => {
    await expect(
      service.execute(new DeleteUserCommand({ userId: testId('user-uuid'), confirmation: 'nope' })),
    ).rejects.toMatchObject({ code: UserErrors.DELETE_CONFIRMATION_MISMATCH.code });
    expect(calls).toEqual([]);
  });

  it('refuses an account a workspace that stays still names, before anything goes', async () => {
    held = true;

    await expect(
      service.execute(new DeleteUserCommand({ userId: testId('user-uuid') })),
    ).rejects.toMatchObject({ code: UserErrors.HELD_ELSEWHERE.code });
    expect(calls).toEqual([]);
  });

  it('throws NOT_FOUND when the user does not exist', async () => {
    vi.mocked(repo.findOneById).mockResolvedValue(None);

    await expect(
      service.execute(new DeleteUserCommand({ userId: testId('bad-uuid') })),
    ).rejects.toMatchObject({ code: UserErrors.NOT_FOUND.code });
  });
});
