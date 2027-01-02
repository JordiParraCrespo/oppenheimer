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
import { UploadAvatarCommand } from '../upload-avatar.command';
import { UploadAvatarCommandHandler } from '../upload-avatar.command-handler';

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

function command(): UploadAvatarCommand {
  return new UploadAvatarCommand({
    userId: testId('user-uuid'),
    buffer: Buffer.from('png'),
    mimeType: 'image/png',
    size: 3,
  });
}

describe('UploadAvatarCommandHandler', () => {
  let repo: Pick<UserRepositoryPort, 'findOneById' | 'edit'>;
  let avatars: ReturnType<typeof avatarStorageAdapterFake>;
  let service: UploadAvatarCommandHandler;
  const sessionCache = { refreshUser: vi.fn().mockResolvedValue(undefined) };
  let user: UserEntity;

  beforeEach(() => {
    user = makeUser('avatars/user-uuid.jpg');
    repo = {
      findOneById: vi.fn(async () => Some(user)),
      edit: vi.fn(async (_id, change) => {
        change(user);
        return Some(user);
      }),
    };
    avatars = avatarStorageAdapterFake({
      store: async () => 'avatars/user-uuid.png',
      remove: async () => undefined,
    });
    service = new UploadAvatarCommandHandler(
      userRepositoryFake(repo),
      avatars,
      sessionCacheFake(sessionCache),
      new FakeClock(Time.fromDate(NOW)),
    );
  });

  it('saves the profile, refreshes the cached sessions, then removes the previous object', async () => {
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

    await service.execute(command());

    expect(sessionCache.refreshUser).toHaveBeenCalledWith('user-uuid');
    expect(order).toEqual(['edit', 'refresh', 'remove']);
    expect(avatars.remove).toHaveBeenCalledWith('avatars/user-uuid.jpg');
  });

  it('points the profile at the new key', async () => {
    await service.execute(command());

    expect(avatars.store).toHaveBeenCalledWith('user-uuid', expect.any(Buffer), 'image/png', 3);
    expect(user.avatarUrl).toBe('avatars/user-uuid.png');
    expect(user.updatedAt).toEqual(NOW);
    expect(repo.edit).toHaveBeenCalledWith('user-uuid', expect.any(Function));
  });

  it('does not delete the object it just wrote when the key is unchanged', async () => {
    user = makeUser('avatars/user-uuid.png');

    await service.execute(command());

    expect(avatars.remove).not.toHaveBeenCalled();
    expect(user.avatarUrl).toBe('avatars/user-uuid.png');
  });

  it('leaves the old avatar in place when storing the new one fails', async () => {
    avatars.store.mockRejectedValue(
      new AppError({
        code: 'PROFILE_004',
        message: 'That file type is not supported for an avatar',
        httpStatus: 415,
      }),
    );

    await expect(service.execute(command())).rejects.toBeInstanceOf(AppError);

    expect(user.avatarUrl).toBe('avatars/user-uuid.jpg');
    expect(repo.edit).not.toHaveBeenCalled();
    expect(avatars.remove).not.toHaveBeenCalled();
  });

  it('reports a missing profile', async () => {
    vi.mocked(repo.findOneById).mockResolvedValue(None);

    const error = await service.execute(command()).catch((e) => e as AppError);

    expect((error as AppError).code).toBe('PROFILE_001');
    expect(avatars.store).not.toHaveBeenCalled();
  });
});
