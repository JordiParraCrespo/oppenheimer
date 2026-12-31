import { randomUUID } from 'node:crypto';
import { newId, OutboxService } from '@oppenheimer/backend-ddd';
import type { OrganizationId, SessionId, UserId } from '@oppenheimer/shared';
import type { DataSource } from 'typeorm';
import { testId } from '../../__tests__/ids.spec-support';
import { Session } from '../../auth/database/session.orm-entity';
import { SessionSelectionRepository } from '../../auth/database/session-selection.repository';
import { RoleOrmEntity } from '../../roles/database/role.orm-entity';
import { RoleMapper } from '../../roles/database/roles.mapper';
import { UserRoleOrmEntity } from '../../roles/database/user-role.orm-entity';
import { UserRoleRepository } from '../../roles/database/user-role.repository';
import { InterleavedWrites } from '../../users/__tests__/interleaved-write.spec-support';
import { UserOrmEntity } from '../../users/database/user.orm-entity';
import { WorkspaceAccountErasure } from '../application/workspace-account-erasure.resolver';
import { MemberOrmEntity } from '../database/member.orm-entity';
import { OrganizationOrmEntity } from '../database/organization.orm-entity';
import { PersonalWorkspaceRepository } from '../database/personal-workspace.repository';
import { WorkspaceLookupRepository } from '../database/workspace-lookup.repository';
import { PersonalWorkspaceEntity } from '../domain/personal-workspace.entity';

/**
 * The workspace an account is given and, with the account, loses, against the
 * migrated schema: one per account however many ask at once, whole or not at
 * all, and never another account's. How it is named is
 * `personal-workspace.entity.spec.ts`; sign-up through the running app is
 * `e2e/tests/api/sign-up.spec.ts`.
 */
describe('the personal workspace (integration)', () => {
  let writes: InterleavedWrites;
  let ownerRoleId: string;
  let ownerId: UserId;

  beforeAll(async () => {
    writes = await InterleavedWrites.open([
      MemberOrmEntity,
      OrganizationOrmEntity,
      RoleOrmEntity,
      Session,
      UserOrmEntity,
      UserRoleOrmEntity,
    ]);
    [{ id: ownerRoleId }] = await writes.rival.query(
      `SELECT "id" FROM "role" WHERE "name" = 'owner' AND "organizationId" IS NULL`,
    );
  }, 180000);

  afterAll(async () => {
    await writes?.close();
  });

  beforeEach(async () => {
    ownerId = await seedUser();
  });

  async function seedUser(): Promise<UserId> {
    const id = newId<UserId>();
    await writes.rival.query(
      `INSERT INTO "user" ("id", "name", "email", "firstName", "lastName")
       VALUES ($1, 'Ada', $2, 'Ada', 'L')`,
      [id, `${id}@example.com`],
    );
    return id;
  }

  async function seedSession(userId: UserId, organizationId: OrganizationId | null = null) {
    const id = newId<SessionId>();
    await writes.rival.query(
      `INSERT INTO "session" ("id", "userId", "token", "expiresAt", "activeOrganizationId")
       VALUES ($1, $2, $3, now() + interval '1 day', $4)`,
      [id, userId, `token-${id}`, organizationId],
    );
    return id;
  }

  const repositoryOn = (on: DataSource) =>
    new PersonalWorkspaceRepository(
      new OutboxService(on),
      new UserRoleRepository(
        on.getRepository(UserRoleOrmEntity),
        on.getRepository(RoleOrmEntity),
        new RoleMapper(),
      ),
      new SessionSelectionRepository(),
    );

  const lookup = () =>
    new WorkspaceLookupRepository(
      writes.rival.getRepository(OrganizationOrmEntity),
      writes.rival.getRepository(MemberOrmEntity),
    );

  const workspaceFor = (userId: UserId) =>
    PersonalWorkspaceEntity.provisionFor({
      ownerId: userId,
      ownerEmail: `${userId}@example.com`,
      ownerName: 'Ada',
      ownerRoleId,
    });

  const selectedBy = async (sessionId: SessionId): Promise<string | null> =>
    (
      await writes.rival.query(`SELECT "activeOrganizationId" FROM "session" WHERE "id" = $1`, [
        sessionId,
      ])
    )[0].activeOrganizationId;

  const grantsOf = (userId: UserId): Promise<unknown[]> =>
    writes.rival.query(`SELECT "roleId", "organizationId" FROM "user_role" WHERE "userId" = $1`, [
      userId,
    ]);

  const exists = async (organizationId: OrganizationId): Promise<boolean> =>
    (await lookup().slugOf(organizationId)) !== null;

  it('gives the account one it owns, holds the role in, and has open', async () => {
    const stranger = await seedUser();
    const [mine, theirs] = [await seedSession(ownerId), await seedSession(stranger)];
    const workspace = workspaceFor(ownerId);

    await expect(repositoryOn(writes.subject).provision(workspace)).resolves.toBe(true);

    expect(await lookup().ownedBy(ownerId)).toEqual([workspace.id]);
    expect(await lookup().ownerOf(workspace.id)).toBe(ownerId);
    expect(await lookup().slugOf(workspace.id)).toBe(workspace.slug.value);
    expect(await grantsOf(ownerId)).toEqual([
      { roleId: ownerRoleId, organizationId: workspace.id },
    ]);
    expect(await selectedBy(testId(mine))).toBe(workspace.id);
    expect(await writes.eventsOf(workspace.id)).toEqual([
      'PersonalWorkspaceProvisionedDomainEvent',
    ]);

    expect(await lookup().isMember(workspace.id, stranger)).toBe(false);
    expect(await lookup().ownedBy(stranger)).toEqual([]);
    expect(await selectedBy(testId(theirs))).toBeNull();
  });

  // Breaks when the membership is counted without holding the account: sign-up
  // and the seed would each see none and leave the person two workspaces.
  it('gives one when two provisions run at once, and the loser announces nothing', async () => {
    const [winner, loser] = [workspaceFor(ownerId), workspaceFor(ownerId)];
    let second: boolean | undefined;

    const first = await writes.during(() => repositoryOn(writes.subject).provision(winner), {
      after: /FROM "member"/,
      write: async () => {
        second = await repositoryOn(writes.rival).provision(loser);
      },
    });

    expect([first, second]).toEqual([true, false]);
    expect(await lookup().ownedBy(ownerId)).toEqual([winner.id]);
    expect(await exists(loser.id)).toBe(false);
    expect(await writes.eventsOf(loser.id)).toEqual([]);
  });

  it('writes no part of it when its event cannot be staged', async () => {
    const session = await seedSession(ownerId);
    const workspace = workspaceFor(ownerId);

    await writes.whileTheOutboxRefuses(async () => {
      await expect(repositoryOn(writes.subject).provision(workspace)).rejects.toThrow(/refuse_all/);
    });

    expect(await exists(workspace.id)).toBe(false);
    expect(await grantsOf(ownerId)).toEqual([]);
    expect(await selectedBy(session)).toBeNull();
  });

  // Breaks when erasure takes every workspace the person is in: deleting one
  // account would delete another's work.
  it('erases what the account owns, and not where it is only a member', async () => {
    const host = await seedUser();
    const [own, visited] = [workspaceFor(ownerId), workspaceFor(host)];
    const workspaces = repositoryOn(writes.subject);
    await workspaces.provision(own);
    await workspaces.provision(visited);
    await writes.rival.query(
      `INSERT INTO "member" ("id", "organizationId", "userId", "role", "createdAt")
       VALUES ($1, $2, $3, 'member', now() - interval '1 day')`,
      [randomUUID(), visited.id, ownerId],
    );
    expect(await lookup().ownerOf(visited.id)).toBe(host);

    await new WorkspaceAccountErasure(lookup(), workspaces).eraseFor(ownerId);

    expect(await exists(own.id)).toBe(false);
    // What the api-tokens module revokes the tokens pinned to it on.
    expect(await writes.eventsOf(own.id)).toContain('OrganizationDeletedDomainEvent');
    expect(await writes.eventsOf(visited.id)).not.toContain('OrganizationDeletedDomainEvent');
    expect(await grantsOf(ownerId)).toEqual([]);
    expect(await lookup().ownedBy(host)).toEqual([visited.id]);
    expect(await lookup().isMember(visited.id, ownerId)).toBe(true);
  });

  // Breaks when the event is staged after the delete has committed: what it owes
  // is then lost with the process.
  it('erases nothing when its event cannot be staged', async () => {
    const own = workspaceFor(ownerId);
    const workspaces = repositoryOn(writes.subject);
    await workspaces.provision(own);

    await writes.whileTheOutboxRefuses(async () => {
      await expect(workspaces.eraseUnlessHeld(own.id)).rejects.toThrow(/refuse_all/);
    });
    expect(await exists(own.id)).toBe(true);

    await expect(workspaces.eraseUnlessHeld(own.id)).resolves.toBe(true);
    expect(await exists(own.id)).toBe(false);
  });

  it('announces no organization that was not there to erase', async () => {
    const gone = newId<OrganizationId>();

    await repositoryOn(writes.subject).erase([gone]);

    expect(await writes.eventsOf(gone)).toEqual([]);
  });

  it('keeps a session on the organization it already has open', async () => {
    const host = await seedUser();
    const open = workspaceFor(host);
    await repositoryOn(writes.subject).provision(open);
    const session = await seedSession(ownerId, open.id);

    await repositoryOn(writes.subject).provision(workspaceFor(ownerId));

    expect(await selectedBy(session)).toBe(open.id);
  });

  // Regression: deleting one of two owners took the workspace, and the other
  // owner's work with it.
  it('leaves a workspace that somebody else owns too', async () => {
    const workspaces = repositoryOn(writes.rival);
    const shared = workspaceFor(ownerId);
    await workspaces.provision(shared);
    const coOwner = await seedUser();
    await writes.rival.query(
      `INSERT INTO "member" ("id", "organizationId", "userId", "role", "createdAt")
       VALUES ($1, $2, $3, 'owner', now())`,
      [randomUUID(), shared.id, coOwner],
    );

    await new WorkspaceAccountErasure(lookup(), workspaces).eraseFor(ownerId);

    expect(await exists(shared.id)).toBe(true);
    expect(await lookup().ownedBy(coOwner)).toEqual([shared.id]);
  });
});
