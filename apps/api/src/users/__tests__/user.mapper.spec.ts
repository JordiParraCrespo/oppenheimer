import { describe, expect, it } from 'vitest';
import { UserMapper } from '../database/user.mapper';
import { UserOrmEntity } from '../database/user.orm-entity';
import { UserEntity } from '../domain/user.entity';
import { Email } from '../domain/value-objects/email.value-object';

function makeUser(
  firstName: string,
  lastName: string,
  ban: { banned: boolean; banExpires: Date | null } = { banned: false, banExpires: null },
): UserEntity {
  return UserEntity.create({
    id: 'user-uuid',
    props: {
      email: new Email({ value: 'adri@example.com' }),
      firstName,
      lastName,
      phone: null,
      jobTitle: null,
      username: null,
      avatarUrl: 'avatars/user-uuid.png',
      role: 'user',
      isActive: true,
      emailVerified: true,
      ...ban,
    },
  });
}

describe('UserMapper.toPersistence', () => {
  const mapper = new UserMapper();

  it('derives the Better Auth display name from the first and last name', () => {
    const record = mapper.toPersistence(makeUser('Adrián', 'Rodrigo'));

    expect(record.name).toBe('Adrián Rodrigo');
  });

  it('trims surrounding whitespace out of the derived name', () => {
    expect(mapper.toPersistence(makeUser(' Adri ', ' Rodrigo ')).name).toBe('Adri   Rodrigo');
  });

  it('round-trips the avatar key through `image`', () => {
    expect(mapper.toPersistence(makeUser('A', 'B')).image).toBe('avatars/user-uuid.png');
  });

  it('never writes the ban columns, which the admin plugin owns', () => {
    const record = mapper.toPersistence(
      makeUser('A', 'B', { banned: true, banExpires: new Date('2030-01-01T00:00:00.000Z') }),
    );

    expect(record.banned).toBeUndefined();
    expect(record.banReason).toBeUndefined();
    expect(record.banExpires).toBeUndefined();
  });
});

describe('UserMapper.toDomain', () => {
  const mapper = new UserMapper();

  /**
   * GitHub and Google sign-ups store one-word names with an empty last name.
   * Refusing to read that row broke everything that reads the person: their
   * profile, starting a session, their host's hello.
   */
  it('reads an account that has no last name', () => {
    const record = mapper.toPersistence(makeUser('Cher', ''));
    record.createdAt = new Date('2030-01-01T00:00:00.000Z');
    record.updatedAt = record.createdAt;

    expect(mapper.toDomain(record).lastName).toBe('');
    expect(record.name).toBe('Cher');
  });

  function recordWith(overrides: Partial<UserOrmEntity>): UserOrmEntity {
    return Object.assign(new UserOrmEntity(), {
      id: 'user-uuid',
      email: 'adri@example.com',
      firstName: 'Adri',
      lastName: 'Rodrigo',
      phone: null,
      jobTitle: null,
      username: null,
      image: null,
      role: 'user',
      isActive: true,
      emailVerified: true,
      banned: false,
      banReason: null,
      banExpires: null,
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      updatedAt: new Date('2026-01-01T00:00:00.000Z'),
      ...overrides,
    });
  }

  it('carries the ban onto the aggregate', () => {
    const banExpires = new Date('2030-01-01T00:00:00.000Z');
    const user = mapper.toDomain(recordWith({ banned: true, banExpires }));

    expect(user.banned).toBe(true);
    expect(user.banExpires).toEqual(banExpires);
  });

  it('reads a record with the ban columns unset as not banned', () => {
    // The record `save` hands back is the one `toPersistence` wrote.
    const record = recordWith({});
    Reflect.deleteProperty(record, 'banned');
    Reflect.deleteProperty(record, 'banExpires');

    const user = mapper.toDomain(record);

    expect(user.banned).toBe(false);
    expect(user.banExpires).toBeNull();
  });
});
