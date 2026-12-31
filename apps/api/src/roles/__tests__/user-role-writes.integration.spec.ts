import { randomUUID } from 'node:crypto';
import { newId } from '@oppenheimer/backend-ddd/domain';
import type { OrganizationId, UserId } from '@oppenheimer/shared';
import type { DataSource } from 'typeorm';
import { InterleavedWrites } from '../../users/__tests__/interleaved-write.spec-support';
import { AuthzVersionRepository } from '../database/authz-version.repository';
import { RoleOrmEntity } from '../database/role.orm-entity';
import { RoleMapper } from '../database/roles.mapper';
import { UserRoleOrmEntity } from '../database/user-role.orm-entity';
import { UserRoleRepository } from '../database/user-role.repository';

/**
 * `UserRoleRepository` on Postgres: two replacements of one person's roles at
 * once, and what a write or a read in one organization does to another's. The
 * regression: a replacement deletes the rows it sees and inserts its own, so
 * two at once left both sets, a revoked role among them.
 */
describe('writes to a person’s roles (integration)', () => {
  const DELETED = /DELETE FROM "user_role"/;

  let writes: InterleavedWrites;
  let ids: { user: UserId; other: UserId; here: OrganizationId; elsewhere: OrganizationId };
  let roles: Record<'a' | 'b' | 'owner' | 'member', string>;

  beforeAll(async () => {
    writes = await InterleavedWrites.open([RoleOrmEntity, UserRoleOrmEntity]);
  }, 180000);

  afterAll(async () => {
    await writes?.close();
  });

  beforeEach(async () => {
    ids = { user: newId(), other: newId(), here: newId(), elsewhere: newId() };
    for (const id of [ids.user, ids.other]) {
      await writes.rival.query(
        `INSERT INTO "user" ("id", "name", "email", "firstName", "lastName")
         VALUES ($1, 'Ada', $2, 'Ada', 'L')`,
        [id, `${id}@example.com`],
      );
    }
    for (const id of [ids.here, ids.elsewhere]) {
      await writes.rival.query(
        `INSERT INTO "organization" ("id", "name", "slug") VALUES ($1, 'Acme', $2)`,
        [id, `acme-${id}`],
      );
    }
    roles = {
      a: await customRole('a'),
      b: await customRole('b'),
      owner: await systemRole('owner'),
      member: await systemRole('user'),
    };
  });

  async function customRole(name: string): Promise<string> {
    const id = randomUUID();
    await writes.rival.query(
      `INSERT INTO "role" ("id", "name", "organizationId") VALUES ($1, $2, $3)`,
      [id, `${name}-${id}`, ids.here],
    );
    return id;
  }

  async function systemRole(name: string): Promise<string> {
    const [role] = await writes.rival.query(
      `SELECT "id" FROM "role" WHERE "name" = $1 AND "organizationId" IS NULL`,
      [name],
    );
    return role.id;
  }

  const repositoryOn = (on: DataSource) =>
    new UserRoleRepository(
      on.getRepository(UserRoleOrmEntity),
      on.getRepository(RoleOrmEntity),
      new RoleMapper(),
    );
  const subject = () => repositoryOn(writes.subject);
  const rival = () => repositoryOn(writes.rival);

  const held = async (
    organizationId: OrganizationId | null,
    userId = ids.user,
  ): Promise<string[]> => {
    const rows: { roleId: string }[] = await writes.rival.query(
      `SELECT "roleId" FROM "user_role"
        WHERE "userId" = $1 AND "organizationId" IS NOT DISTINCT FROM $2`,
      [userId, organizationId],
    );
    return rows.map((row) => row.roleId).sort();
  };
  const versions = (organizationId: OrganizationId | null) =>
    new AuthzVersionRepository(writes.rival).read(ids.user, organizationId);

  describe.each([
    ['in an organization', () => ids.here],
    ['globally', () => null],
  ])('two replacements at once %s', (_where, scope) => {
    it('leave the later one’s roles, not both sets', async () => {
      const before = await versions(scope());

      await writes.during(() => subject().setRolesForUser(ids.user, [roles.a], scope()), {
        after: DELETED,
        write: () => rival().setRolesForUser(ids.user, [roles.b], scope()),
      });

      expect(await held(scope())).toEqual([roles.b]);
      const after = await versions(scope());
      const counter = scope() ? 'organization' : 'user';
      expect(Number(after[counter]) - Number(before[counter])).toBeGreaterThanOrEqual(2);
    });

    it('may name the same role', async () => {
      await writes.during(() => subject().setRolesForUser(ids.user, [roles.a], scope()), {
        after: DELETED,
        write: () => rival().setRolesForUser(ids.user, [roles.a], scope()),
      });

      expect(await held(scope())).toEqual([roles.a]);
    });
  });

  it('a removal that meets a replacement leaves the person with nothing', async () => {
    await writes.during(() => subject().setRolesForUser(ids.user, [roles.a], ids.here), {
      after: DELETED,
      write: () => rival().setRolesForUser(ids.user, [], ids.here),
    });

    expect(await held(ids.here)).toEqual([]);
  });

  it('a membership changed twice at once keeps one membership role', async () => {
    await writes.during(() => subject().replaceMembershipRole(ids.user, ids.here, roles.owner), {
      after: DELETED,
      write: () => rival().replaceMembershipRole(ids.user, ids.here, roles.member),
    });

    expect(await held(ids.here)).toEqual([roles.member]);
  });

  it('a role granted while a replacement names it is held once', async () => {
    await writes.during(() => subject().setRolesForUser(ids.user, [roles.a], ids.here), {
      after: DELETED,
      write: () => rival().assignRoleToUser(ids.user, roles.a, ids.here),
    });

    expect(await held(ids.here)).toEqual([roles.a]);
  });

  it('replaces one organization’s assignments and nobody else’s', async () => {
    await rival().setRolesForUser(ids.user, [roles.a], ids.here);
    await rival().setRolesForUser(ids.user, [roles.a], ids.elsewhere);
    await rival().setRolesForUser(ids.user, [roles.member], null);
    await rival().setRolesForUser(ids.other, [roles.a], ids.here);
    const elsewhere = await versions(ids.elsewhere);

    await subject().setRolesForUser(ids.user, [roles.b], ids.here);

    expect(await held(ids.here)).toEqual([roles.b]);
    expect(await held(ids.elsewhere)).toEqual([roles.a]);
    expect(await held(null)).toEqual([roles.member]);
    expect(await held(ids.here, ids.other)).toEqual([roles.a]);
    expect(await versions(ids.elsewhere)).toEqual(elsewhere);
  });

  it('reads the roles held globally and in the organization asked about alone', async () => {
    await rival().setRolesForUser(ids.user, [roles.member], null);
    await rival().setRolesForUser(ids.user, [roles.a], ids.here);
    await rival().setRolesForUser(ids.user, [roles.b], ids.elsewhere);

    const found = await subject().findRolesForUser(ids.user, ids.here);
    const page = await subject().findRolesPageForUser(ids.user, ids.here, {
      limit: 10,
    });

    expect(found.map((role) => role.id).sort()).toEqual([roles.a, roles.member].sort());
    expect(page.items.map((role) => role.id).sort()).toEqual([roles.a, roles.member].sort());
    expect(page.total).toBe(2);
  });
});
