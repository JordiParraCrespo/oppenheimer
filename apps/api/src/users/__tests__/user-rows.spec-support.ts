import type { UserId } from '@oppenheimer/shared';
import { UserEntity, type UserProps } from '../domain/user.entity';
import { Email } from '../domain/value-objects/email.value-object';

/** An active account with a verified address, `overrides` aside. */
export function storedUser(id: UserId, overrides: Partial<UserProps> = {}): UserEntity {
  return UserEntity.create({
    id,
    props: {
      email: new Email({ value: `${id}@example.com` }),
      firstName: 'Ada',
      lastName: 'Lovelace',
      phone: null,
      jobTitle: null,
      username: null,
      avatarUrl: null,
      role: 'user',
      isActive: true,
      emailVerified: true,
      banned: false,
      banExpires: null,
      ...overrides,
    },
  });
}
