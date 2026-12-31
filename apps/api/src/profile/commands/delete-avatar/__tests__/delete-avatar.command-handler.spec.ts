import { AppError, FakeClock, Time } from '@oppenheimer/backend-core';
import { None, Some } from 'oxide.ts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import { sessionCacheFake } from '../../../../auth/__tests__/auth-ports.spec-support';
import { userRepositoryFake } from '../../../../users/__tests__/users-ports.spec-support';
import type { UserRepositoryPort } from '../../../../users/database/user.repository.port';
import { UserEntity } from '../../../../users/domain/user.entity';
import { Email } from '../../../../users/domain/value-objects/email.value-object';
import { avatarStorageAdapterFake } from '../../../__tests__/profile-collaborators.spec-support';
import { DeleteAvatarCommand } from '../delete-avatar.command';
import { DeleteAvatarCommandHandler } from '../delete-avatar.command-handler';

const NOW = new Date('2027-01-01T12:00:00.000Z');

function makeUser(avatarUrl: string | null): UserEntity {
  return UserEntity.create({
    id: testId('user-uuid'),
    props: {
      email: new Email({ value: 'adri@example.com' }),
      firstName: 'Adri',
      lastName: 'Rodrigo',
      phone: null,
      jobTitle: null,
      username: null,
      avatarUrl,
      role: 'user',
      isActive: true,
      emailVerified: true,
      banned: false,
      banExpires: null,
    },
  });
}

describe('DeleteAvatarCommandHandler', () => {
  let repo: Pick<UserRepositoryPort, 'edit'>;
  let avatars: ReturnType<typeof avatarStorageAdapterFake>;
  const sessionCache = { refreshUser: vi.fn().mockResolvedValue(undefined) };
  let service: DeleteAvatarCommandHandler;
  let user: UserEntity;

  beforeEach(() => {
    user = makeUser('avatars/user-uuid.png');
    repo = {
      edit: vi.fn(async (_id, change) => {
        change(user);
        return Some(user);
      }),
    };
    avatars = avatarStorageAdapterFake({ remove: async () => undefined });
    service = new DeleteAvatarCommandHandler(
      userRepositoryFake(repo),
      avatars,
      sessionCacheFake(sessionCache),
      new FakeClock(Time.fromDate(NOW)),
    );
  });

  it('saves the profile, refreshes the cached sessions, then removes the object', async () => {
    const order: string[] = [];
    vi.mocked(repo.edit).mockImplementation(async (_id, change) => {
      change(user);
      order.push('edit');
      return Some(user);
    });
    sessionCache.refreshUser.mockImplementation(async () => {
      order.push('refresh');
    });
    avatars.remove.mockImplementation(async () => {
      order.push('remove');
    });

    await service.execute(new DeleteAvatarCommand({ userId: testId('user-uuid') }));

    expect(sessionCache.refreshUser).toHaveBeenCalledWith('user-uuid');
    expect(order).toEqual(['edit', 'refresh', 'remove']);
  });

  it('clears the profile and removes the object', async () => {
    await service.execute(new DeleteAvatarCommand({ userId: testId('user-uuid') }));

    expect(user.avatarUrl).toBeNull();
    expect(user.updatedAt).toEqual(NOW);
    expect(avatars.remove).toHaveBeenCalledWith('avatars/user-uuid.png');
  });

  it('succeeds when there is no avatar to clear', async () => {
    user = makeUser(null);

    await expect(
      service.execute(new DeleteAvatarCommand({ userId: testId('user-uuid') })),
    ).resolves.toBe('user-uuid');
    expect(avatars.remove).toHaveBeenCalledWith(null);
  });

  it('reports a missing profile', async () => {
    vi.mocked(repo.edit).mockResolvedValue(None);

    const error = await service
      .execute(new DeleteAvatarCommand({ userId: testId('ghost') }))
      .catch((e) => e as AppError);

    expect((error as AppError).code).toBe('PROFILE_001');
    expect(avatars.remove).not.toHaveBeenCalled();
  });
});
