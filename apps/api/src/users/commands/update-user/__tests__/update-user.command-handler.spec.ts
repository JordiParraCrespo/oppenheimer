import { FakeClock, Time } from '@oppenheimer/backend-core';
import { None, Some } from 'oxide.ts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import { sessionCacheFake } from '../../../../auth/__tests__/auth-ports.spec-support';
import {
  accountChangePolicyFake,
  userRepositoryFake,
} from '../../../__tests__/users-ports.spec-support';
import type { UserRepositoryPort } from '../../../database/user.repository.port';
import { UserDeactivatedDomainEvent } from '../../../domain/events/user-deactivated.domain-event';
import { UserEntity } from '../../../domain/user.entity';
import { UserErrors } from '../../../domain/user.errors';
import { Email } from '../../../domain/value-objects/email.value-object';
import { UpdateUserCommand } from '../update-user.command';
import { UpdateUserCommandHandler } from '../update-user.command-handler';

const NOW = new Date('2027-01-01T12:00:00.000Z');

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

describe('UpdateUserCommandHandler', () => {
  let service: UpdateUserCommandHandler;
  let repo: Pick<UserRepositoryPort, 'edit'>;
  let user: UserEntity;
  const sessionCache = { refreshUser: vi.fn().mockResolvedValue(undefined) };

  beforeEach(() => {
    user = makeUser();
    repo = {
      edit: vi.fn(async (_id, change) => {
        change(user);
        return Some(user);
      }),
    };
    service = new UpdateUserCommandHandler(
      userRepositoryFake(repo),
      sessionCacheFake(sessionCache),
      accountChangePolicyFake(),
      new FakeClock(Time.fromDate(NOW)),
    );
  });

  it('refreshes the cached sessions, so a deactivation refuses the next request', async () => {
    const order: string[] = [];
    vi.mocked(repo.edit).mockImplementation(async (_id, change) => {
      change(user);
      order.push('edit');
      return Some(user);
    });
    sessionCache.refreshUser.mockImplementation(async () => {
      order.push('refresh');
    });

    await service.execute(new UpdateUserCommand({ userId: testId('user-uuid'), isActive: false }));

    expect(sessionCache.refreshUser).toHaveBeenCalledWith('user-uuid');
    expect(order).toEqual(['edit', 'refresh']);
  });

  it('applies the profile update through the aggregate and persists it', async () => {
    const id = await service.execute(
      new UpdateUserCommand({
        userId: testId('user-uuid'),
        firstName: 'Updated',
        isActive: false,
      }),
    );

    expect(id).toBe('user-uuid');
    expect(repo.edit).toHaveBeenCalledTimes(1);
    expect(repo.edit).toHaveBeenCalledWith('user-uuid', expect.any(Function));
    expect(user.firstName).toBe('Updated');
    expect(user.isActive).toBe(false);
    expect(user.lastName).toBe('User');
    expect(user.updatedAt).toEqual(NOW);
  });

  it('stages one UserDeactivatedDomainEvent when an active account is deactivated', async () => {
    await service.execute(new UpdateUserCommand({ userId: testId('user-uuid'), isActive: false }));

    // The repository stages `domainEvents` on the outbox in the edit's transaction.
    const events = user.domainEvents.filter((e) => e instanceof UserDeactivatedDomainEvent);
    expect(events).toHaveLength(1);
    expect(events[0].aggregateId).toBe('user-uuid');
  });

  it('raises nothing when the account was already deactivated', async () => {
    user.updateProfile({ isActive: false }, NOW);
    user.clearEvents();

    await service.execute(new UpdateUserCommand({ userId: testId('user-uuid'), isActive: false }));

    expect(user.domainEvents).toHaveLength(0);
  });

  it('raises nothing for a profile update that leaves the account active', async () => {
    await service.execute(
      new UpdateUserCommand({ userId: testId('user-uuid'), firstName: 'Updated' }),
    );

    expect(user.domainEvents).toHaveLength(0);
  });

  it('throws NOT_FOUND when the user does not exist', async () => {
    vi.mocked(repo.edit).mockResolvedValue(None);

    await expect(
      service.execute(new UpdateUserCommand({ userId: testId('bad-uuid'), firstName: 'X' })),
    ).rejects.toMatchObject({ code: UserErrors.NOT_FOUND.code });
  });
});
