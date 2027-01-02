import { Duration, FakeClock, Time } from '@oppenheimer/backend-core';
import { None, Some } from 'oxide.ts';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { testId } from '../../../__tests__/ids.spec-support';
import { userRepositoryFake } from '../../__tests__/users-ports.spec-support';
import type { UserRepositoryPort } from '../../database/user.repository.port';
import { UserEntity, type UserProps } from '../../domain/user.entity';
import { Email } from '../../domain/value-objects/email.value-object';
import { UserCredentialOwnerAdapter } from '../credential-owner.adapter';

const NOW = new Date('2027-01-01T12:00:00.000Z');

function makeUser(standing: Partial<Pick<UserProps, 'isActive' | 'banned' | 'banExpires'>>) {
  return UserEntity.create({
    id: testId('user-uuid'),
    props: {
      email: new Email({ value: 'owner@example.com' }),
      firstName: 'Owner',
      lastName: 'Example',
      phone: null,
      jobTitle: null,
      username: null,
      avatarUrl: null,
      role: 'user',
      isActive: true,
      emailVerified: true,
      banned: false,
      banExpires: null,
      ...standing,
    },
  });
}

describe('UserCredentialOwnerAdapter', () => {
  let users: Pick<UserRepositoryPort, 'findOneById'>;
  let adapter: UserCredentialOwnerAdapter;

  beforeEach(() => {
    users = { findOneById: vi.fn() };
    adapter = new UserCredentialOwnerAdapter(
      userRepositoryFake(users),
      new FakeClock(Time.fromDate(NOW)),
    );
  });

  const withOwner = (user: UserEntity) =>
    vi.mocked(users.findOneById).mockResolvedValue(Some(user));

  it('returns an active owner who is not banned', async () => {
    withOwner(makeUser({}));
    await expect(adapter.findActiveOwner(testId('user-uuid'))).resolves.toMatchObject({
      id: 'user-uuid',
    });
  });

  it('refuses a missing owner', async () => {
    vi.mocked(users.findOneById).mockResolvedValue(None);
    await expect(adapter.findActiveOwner(testId('user-uuid'))).resolves.toBeNull();
  });

  it('refuses a deactivated owner', async () => {
    withOwner(makeUser({ isActive: false }));
    await expect(adapter.findActiveOwner(testId('user-uuid'))).resolves.toBeNull();
  });

  it('refuses an owner banned with no expiry', async () => {
    // Regression: only `isActive` was checked, so a banned owner's API tokens
    // and OAuth grants kept working.
    withOwner(makeUser({ banned: true, banExpires: null }));
    await expect(adapter.findActiveOwner(testId('user-uuid'))).resolves.toBeNull();
  });

  it('refuses an owner whose ban has not expired yet', async () => {
    withOwner(
      makeUser({ banned: true, banExpires: Time.fromDate(NOW).add(Duration.hours(1)).toDate() }),
    );
    await expect(adapter.findActiveOwner(testId('user-uuid'))).resolves.toBeNull();
  });

  it('accepts an owner whose ban has expired, before the plugin lifts it', async () => {
    withOwner(
      makeUser({
        banned: true,
        banExpires: Time.fromDate(NOW).subtract(Duration.minutes(1)).toDate(),
      }),
    );
    await expect(adapter.findActiveOwner(testId('user-uuid'))).resolves.toMatchObject({
      id: 'user-uuid',
    });
  });

  describe('requireActiveOwner', () => {
    it('answers the owner who may act', async () => {
      withOwner(makeUser({}));
      await expect(adapter.requireActiveOwner(testId('user-uuid'))).resolves.toMatchObject({
        id: 'user-uuid',
      });
    });

    it('refuses anyone else with the opaque credential error', async () => {
      withOwner(makeUser({ isActive: false }));
      await expect(adapter.requireActiveOwner(testId('user-uuid'))).rejects.toMatchObject({
        code: 'TOKEN_003',
      });
    });
  });
});
