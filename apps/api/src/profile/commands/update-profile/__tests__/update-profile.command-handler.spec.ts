import { AppError, FakeClock, Time } from '@oppenheimer/backend-core';
import { None, Some } from 'oxide.ts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import { sessionCacheFake } from '../../../../auth/__tests__/auth-ports.spec-support';
import { userRepositoryFake } from '../../../../users/__tests__/users-ports.spec-support';
import type { UserRepositoryPort } from '../../../../users/database/user.repository.port';
import { UserEntity } from '../../../../users/domain/user.entity';
import { UserErrors } from '../../../../users/domain/user.errors';
import { Email } from '../../../../users/domain/value-objects/email.value-object';
import { UpdateProfileCommand } from '../update-profile.command';
import { UpdateProfileCommandHandler } from '../update-profile.command-handler';

const NOW = new Date('2027-01-01T12:00:00.000Z');

function makeUser(): UserEntity {
  return UserEntity.create({
    id: testId('user-uuid'),
    props: {
      email: new Email({ value: 'adri@example.com' }),
      firstName: 'Adri',
      lastName: 'Rodrigo',
      phone: '+34 600 123 456',
      jobTitle: 'Founder',
      username: null,
      avatarUrl: 'avatars/user-uuid.png',
      role: 'user',
      isActive: true,
      emailVerified: true,
      banned: false,
      banExpires: null,
    },
  });
}

describe('UpdateProfileCommandHandler', () => {
  let service: UpdateProfileCommandHandler;
  let repo: Pick<UserRepositoryPort, 'edit'>;
  let user: UserEntity;
  const sessionCache = { refreshUser: vi.fn().mockResolvedValue(undefined) };

  beforeEach(() => {
    sessionCache.refreshUser.mockClear();
    user = makeUser();
    repo = {
      edit: vi.fn(async (_id, change) => {
        change(user);
        return Some(user);
      }),
    };
    service = new UpdateProfileCommandHandler(
      userRepositoryFake(repo),
      sessionCacheFake(sessionCache),
      new FakeClock(Time.fromDate(NOW)),
    );
  });

  it('refreshes the cached sessions after the row is written', async () => {
    const order: string[] = [];
    vi.mocked(repo.edit).mockImplementation(async () => {
      order.push('edit');
      return Some(user);
    });
    sessionCache.refreshUser.mockImplementation(async () => {
      order.push('refresh');
    });

    await service.execute(
      new UpdateProfileCommand({ userId: testId('user-uuid'), firstName: 'Renamed' }),
    );

    expect(sessionCache.refreshUser).toHaveBeenCalledWith('user-uuid');
    expect(order).toEqual(['edit', 'refresh']);
  });

  it('applies the fields it was given', async () => {
    await service.execute(
      new UpdateProfileCommand({
        userId: testId('user-uuid'),
        firstName: 'Adrián',
        jobTitle: 'SEO lead',
      }),
    );

    expect(user.firstName).toBe('Adrián');
    expect(user.jobTitle).toBe('SEO lead');
    expect(user.updatedAt).toEqual(NOW);
    expect(repo.edit).toHaveBeenCalledWith('user-uuid', expect.any(Function));
  });

  it('leaves fields it was not given alone', async () => {
    await service.execute(
      new UpdateProfileCommand({ userId: testId('user-uuid'), firstName: 'Adrián' }),
    );

    expect(user.lastName).toBe('Rodrigo');
    expect(user.phone).toBe('+34 600 123 456');
  });

  it('clears a field set to null', async () => {
    // `undefined` means "leave it"; only an explicit null empties a field, so a
    // client can clear a phone number without resending the whole card.
    await service.execute(new UpdateProfileCommand({ userId: testId('user-uuid'), phone: null }));

    expect(user.phone).toBeNull();
    expect(user.jobTitle).toBe('Founder');
  });

  it('never touches the avatar', async () => {
    // Avatars have their own endpoints; a profile save must not blank one.
    await service.execute(
      new UpdateProfileCommand({ userId: testId('user-uuid'), firstName: 'Adrián' }),
    );

    expect(user.avatarUrl).toBe('avatars/user-uuid.png');
  });

  it('cannot change the role, even if one is smuggled into the props', async () => {
    // The command has no `role` field at all — this pins that, since the
    // handler is the only thing between a request body and the user aggregate.
    await service.execute(
      new UpdateProfileCommand({
        userId: testId('user-uuid'),
        ...({ role: 'admin', isActive: false } as object),
      }),
    );

    expect(user.role).toBe('user');
    expect(user.isActive).toBe(true);
  });

  it('sets the username the schema normalised, as the aggregate holds it', async () => {
    await service.execute(
      new UpdateProfileCommand({ userId: testId('user-uuid'), username: 'Adri ' }),
    );

    expect(user.username).toBe('adri');
  });

  it('lets a taken username surface as the repository reports it', async () => {
    vi.mocked(repo.edit).mockRejectedValue(new AppError(UserErrors.USERNAME_TAKEN));

    const error = await service
      .execute(new UpdateProfileCommand({ userId: testId('user-uuid'), username: 'taken' }))
      .catch((e) => e as AppError);

    expect((error as AppError).code).toBe('USER_002');
  });

  it('refuses a malformed username at the aggregate', async () => {
    await expect(
      service.execute(
        new UpdateProfileCommand({ userId: testId('user-uuid'), username: 'no spaces' }),
      ),
    ).rejects.toMatchObject({ code: 'GENERIC.ARGUMENT_INVALID' });
    expect(user.username).toBeNull();
    expect(sessionCache.refreshUser).not.toHaveBeenCalled();
  });

  it('clears the username when sent null', async () => {
    user.updateProfile({ username: 'adri' }, NOW);

    await service.execute(
      new UpdateProfileCommand({ userId: testId('user-uuid'), username: null }),
    );

    expect(user.username).toBeNull();
  });

  it('reports a missing profile', async () => {
    vi.mocked(repo.edit).mockResolvedValue(None);

    const error = await service
      .execute(new UpdateProfileCommand({ userId: testId('ghost') }))
      .catch((e) => e as AppError);

    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe('PROFILE_001');
  });
});
