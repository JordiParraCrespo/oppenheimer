import { AppError } from '@oppenheimer/backend-core';
import { None, Some } from 'oxide.ts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { testId } from '../../../../__tests__/ids.spec-support';
import { userRepositoryFake } from '../../../../users/__tests__/users-ports.spec-support';
import type { UserRepositoryPort } from '../../../../users/database/user.repository.port';
import { UserEntity } from '../../../../users/domain/user.entity';
import { Email } from '../../../../users/domain/value-objects/email.value-object';
import { avatarStorageAdapterFake } from '../../../__tests__/profile-collaborators.spec-support';
import { GetProfileQuery } from '../get-profile.query';
import { GetProfileQueryHandler } from '../get-profile.query-handler';

const USER = UserEntity.create({
  id: testId('user-uuid'),
  props: {
    email: new Email({ value: 'adri@example.com' }),
    firstName: 'Adri',
    lastName: 'Rodrigo',
    phone: null,
    jobTitle: null,
    username: null,
    avatarUrl: 'avatars/user-uuid/a.png',
    role: 'user',
    isActive: true,
    emailVerified: true,
    banned: false,
    banExpires: null,
  },
});

describe('GetProfileQueryHandler', () => {
  let repo: Pick<UserRepositoryPort, 'findOneById'>;
  let handler: GetProfileQueryHandler;

  beforeEach(() => {
    repo = { findOneById: vi.fn().mockResolvedValue(Some(USER)) };
    handler = new GetProfileQueryHandler(
      userRepositoryFake(repo),
      avatarStorageAdapterFake({ resolveUrl: async (stored) => `https://cdn.test/${stored}` }),
    );
  });

  it('reads the caller’s own user record, with its picture as a URL to load', async () => {
    await expect(handler.execute(new GetProfileQuery(testId('user-uuid')))).resolves.toEqual({
      user: USER,
      avatarUrl: 'https://cdn.test/avatars/user-uuid/a.png',
    });
    expect(repo.findOneById).toHaveBeenCalledWith('user-uuid');
  });

  it('raises the profile code, not the users module’s', async () => {
    // The route is documented with PROFILE_001; USER_001 would leave the
    // `@ApiProblemResponse` on the endpoint describing a code it never returns.
    vi.mocked(repo.findOneById).mockResolvedValue(None);

    const error = await handler
      .execute(new GetProfileQuery(testId('ghost')))
      .catch((e) => e as AppError);

    expect((error as AppError).code).toBe('PROFILE_001');
  });
});
