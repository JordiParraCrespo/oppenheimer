import { randomUUID } from 'node:crypto';
import { systemClock } from '@oppenheimer/backend-core';
import { newId, OutboxService } from '@oppenheimer/backend-ddd';
import type { UserId } from '@oppenheimer/shared';
import type { DataSource } from 'typeorm';
import { sessionCacheFake } from '../../auth/__tests__/auth-ports.spec-support';
import { InterleavedWrites } from '../../users/__tests__/interleaved-write.spec-support';
import { accountChangePolicyFake } from '../../users/__tests__/users-ports.spec-support';
import { AccountErasureRegistry } from '../../users/application/account-erasure.registry';
import { DeleteUserCommand } from '../../users/commands/delete-user/delete-user.command';
import { DeleteUserCommandHandler } from '../../users/commands/delete-user/delete-user.command-handler';
import { UpdateUserCommand } from '../../users/commands/update-user/update-user.command';
import { UpdateUserCommandHandler } from '../../users/commands/update-user/update-user.command-handler';
import { UserMapper } from '../../users/database/user.mapper';
import { UserOrmEntity } from '../../users/database/user.orm-entity';
import { UserRepository } from '../../users/database/user.repository';
import { DeleteAvatarCommand } from '../commands/delete-avatar/delete-avatar.command';
import { DeleteAvatarCommandHandler } from '../commands/delete-avatar/delete-avatar.command-handler';
import { UpdateProfileCommand } from '../commands/update-profile/update-profile.command';
import { UpdateProfileCommandHandler } from '../commands/update-profile/update-profile.command-handler';
import { UploadAvatarCommand } from '../commands/upload-avatar/upload-avatar.command';
import { UploadAvatarCommandHandler } from '../commands/upload-avatar/upload-avatar.command-handler';
import { avatarStorageAdapterFake } from './profile-collaborators.spec-support';

/**
 * An account's row has several writers: Better Auth (email, verification,
 * bans, role), an admin, and the person. Every command that edits it, on the
 * real repository and Postgres, with another write landing between its read and
 * its write. A command that wrote its whole stale copy back would undo that
 * other write: a demoted admin promoted again, a deactivated account
 * reactivated, by someone changing a phone number.
 */
describe('writes to an account (integration)', () => {
  const READ = /FROM "user"/;

  let writes: InterleavedWrites;
  let userId: UserId;
  let removed: (string | null)[];
  let uploads: number;

  beforeAll(async () => {
    writes = await InterleavedWrites.open([UserOrmEntity]);
  }, 180000);

  afterAll(async () => {
    await writes?.close();
  });

  beforeEach(async () => {
    removed = [];
    uploads = 0;
    userId = newId();
    await writes.rival.query(
      `INSERT INTO "user" ("id", "name", "email", "firstName", "lastName", "phone", "image", "role", "isActive", "emailVerified")
       VALUES ($1, 'Ada Lovelace', $2, 'Ada', 'Lovelace', '+34 600', 'avatars/old.png', 'admin', true, false)`,
      [userId, `${userId}@example.com`],
    );
  });

  /** Each command over a repository on `on`: the subject's connections, or the rival's. */
  function commandsOn(on: DataSource) {
    const users = new UserRepository(
      on.getRepository(UserOrmEntity),
      new UserMapper(),
      new OutboxService(on),
    );
    const sessions = sessionCacheFake({
      refreshUser: async () => undefined,
      evictUser: async () => undefined,
    });
    const avatars = avatarStorageAdapterFake({
      store: async () => `avatars/new-${++uploads}.png`,
      remove: async (key) => {
        removed.push(key);
      },
    });
    return {
      updateUser: (props: { firstName?: string; lastName?: string; isActive?: boolean }) =>
        new UpdateUserCommandHandler(
          users,
          sessions,
          accountChangePolicyFake(),
          systemClock,
        ).execute(new UpdateUserCommand({ userId, ...props })),
      updateProfile: (
        props: { firstName?: string; phone?: string | null; username?: string },
        id = userId,
      ) =>
        new UpdateProfileCommandHandler(users, sessions, systemClock).execute(
          new UpdateProfileCommand({ userId: id, ...props }),
        ),
      uploadAvatar: () =>
        new UploadAvatarCommandHandler(users, avatars, sessions, systemClock).execute(
          new UploadAvatarCommand({
            userId,
            buffer: Buffer.from('png'),
            mimeType: 'image/png',
            size: 3,
          }),
        ),
      deleteAvatar: () =>
        new DeleteAvatarCommandHandler(users, avatars, sessions, systemClock).execute(
          new DeleteAvatarCommand({ userId }),
        ),
      deleteAccount: () =>
        new DeleteUserCommandHandler(
          users,
          new AccountErasureRegistry(),
          sessions,
          accountChangePolicyFake(),
        ).execute(new DeleteUserCommand({ userId })),
    };
  }

  const subject = () => commandsOn(writes.subject);
  const rival = () => commandsOn(writes.rival);

  const row = async (id = userId): Promise<Record<string, unknown> | undefined> =>
    (await writes.rival.query(`SELECT * FROM "user" WHERE "id" = $1`, [id]))[0];

  /** What Better Auth and its admin plugin write: columns no command here may put back. */
  const moderate = () =>
    writes.rival.query(
      `UPDATE "user" SET "role" = 'user', "isActive" = false, "email" = $2, "emailVerified" = true,
              "banned" = true, "banReason" = 'spam' WHERE "id" = $1`,
      [userId, `moved-${userId}@example.com`],
    );
  const moderated = () => ({
    role: 'user',
    isActive: false,
    email: `moved-${userId}@example.com`,
    emailVerified: true,
    banned: true,
    banReason: 'spam',
  });

  describe('keeps a role, deactivation, email, verification and ban written meanwhile', () => {
    it.each([
      ['a profile edit', () => subject().updateProfile({ phone: null }), { phone: null }],
      ['an avatar upload', () => subject().uploadAvatar(), { image: 'avatars/new-1.png' }],
      ['an avatar removal', () => subject().deleteAvatar(), { image: null }],
      [
        'an admin’s rename',
        () => subject().updateUser({ firstName: 'Augusta' }),
        { firstName: 'Augusta', name: 'Augusta Lovelace' },
      ],
    ] as const)('%s', async (_name, edit, changed) => {
      await writes.during(edit, { after: READ, write: moderate });

      expect(await row()).toMatchObject({ ...moderated(), ...changed });
    });

    it('an avatar upload, when they land after the image was stored', async () => {
      await writes.during(() => subject().uploadAvatar(), {
        after: READ,
        skip: 1,
        write: moderate,
      });

      expect(await row()).toMatchObject({ ...moderated(), image: 'avatars/new-1.png' });
    });
  });

  it('keeps two people’s edits of different fields, and the display name made of both', async () => {
    await writes.during(() => subject().updateProfile({ firstName: 'Augusta', phone: '+34 700' }), {
      after: READ,
      write: () => rival().updateUser({ lastName: 'King' }),
    });

    expect(await row()).toMatchObject({
      firstName: 'Augusta',
      lastName: 'King',
      name: 'Augusta King',
      phone: '+34 700',
    });
  });

  it('retires every avatar two uploads replace, and never the one the row ends on', async () => {
    await writes.during(() => subject().uploadAvatar(), {
      after: READ,
      skip: 1,
      write: () => rival().uploadAvatar(),
    });

    const image = (await row())?.image;
    const stored = ['avatars/old.png', 'avatars/new-1.png', 'avatars/new-2.png'];
    expect([...removed].sort()).toEqual(stored.filter((key) => key !== image).sort());
  });

  describe('deactivation', () => {
    it('never leaves an account deactivated without owing the session revocation', async () => {
      await writes.rival.query(`UPDATE "user" SET "isActive" = false WHERE "id" = $1`, [userId]);

      // Decided on a copy that was already inactive, so nothing is owed for it;
      // written over the reactivation, it would leave its new sessions alive.
      await writes.during(() => subject().updateUser({ isActive: false }), {
        after: READ,
        write: () => rival().updateUser({ isActive: true }),
      });

      expect(await row()).toMatchObject({ isActive: true });
      expect(await writes.eventsOf(userId)).toEqual([]);
    });

    it('is raised once by two admins deactivating at once', async () => {
      await writes.during(() => subject().updateUser({ isActive: false }), {
        after: READ,
        write: () => rival().updateUser({ isActive: false }),
      });

      expect(await row()).toMatchObject({ isActive: false });
      expect(await writes.eventsOf(userId)).toEqual(['UserDeactivatedDomainEvent']);
    });

    it('is undone with its event when the event cannot be staged', async () => {
      await writes.whileTheOutboxRefuses(async () => {
        await expect(
          subject().updateUser({ firstName: 'Augusta', isActive: false }),
        ).rejects.toThrow(/refuse_all/);
      });

      expect(await row()).toMatchObject({ isActive: true, firstName: 'Ada', name: 'Ada Lovelace' });
      expect(await writes.eventsOf(userId)).toEqual([]);
    });
  });

  describe('deletion', () => {
    it.each([
      ['has finished', READ],
      ['waits for the first to commit', /^DELETE FROM "user"/],
    ])('is announced once when a second deletion %s', async (_when, after) => {
      await writes.during(() => subject().deleteAccount(), {
        after,
        write: () => rival().deleteAccount(),
      });

      expect(await row()).toBeUndefined();
      expect(await writes.eventsOf(userId)).toEqual(['UserDeletedDomainEvent']);
    });
  });

  it('does not bring back an account deleted meanwhile', async () => {
    const deletion = () => writes.rival.query(`DELETE FROM "user" WHERE "id" = $1`, [userId]);

    await writes.during(() => subject().updateProfile({ firstName: 'Augusta' }), {
      after: READ,
      write: deletion,
    });

    expect(await row()).toBeUndefined();
  });

  it('answers PROFILE_001 when the account is deleted while its avatar uploads', async () => {
    const upload = writes.during(() => subject().uploadAvatar(), {
      after: READ,
      write: () => writes.rival.query(`DELETE FROM "user" WHERE "id" = $1`, [userId]),
    });

    await expect(upload).rejects.toMatchObject({ code: 'PROFILE_001' });
    expect(await row()).toBeUndefined();
  });

  it('refuses a taken username with USER_002 and writes none of the edit', async () => {
    const other = randomUUID();
    await writes.rival.query(
      `INSERT INTO "user" ("id", "name", "email", "firstName", "lastName", "username")
       VALUES ($1, 'Bob B', $2, 'Bob', 'B', $3)`,
      [other, `${other}@example.com`, `u-${other.slice(0, 8)}`],
    );

    await expect(
      subject().updateProfile({ firstName: 'Augusta', username: `u-${other.slice(0, 8)}` }),
    ).rejects.toMatchObject({ code: 'USER_002' });
    expect(await row()).toMatchObject({ firstName: 'Ada', username: null });
  });

  it('leaves updatedAt alone when an edit changes nothing', async () => {
    const before = await row();

    await subject().updateProfile({ firstName: 'Ada' });

    expect(await row()).toEqual(before);
  });
});
