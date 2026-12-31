import { randomUUID } from 'node:crypto';
import { systemClock } from '@oppenheimer/backend-core';
import { newId, OutboxService } from '@oppenheimer/backend-ddd';
import type { OrganizationId, PermissionDefinition } from '@oppenheimer/shared';
import type { DataSource } from 'typeorm';
import { InterleavedWrites } from '../../users/__tests__/interleaved-write.spec-support';
import { CreateRoleCommand } from '../commands/create-role/create-role.command';
import { CreateRoleCommandHandler } from '../commands/create-role/create-role.command-handler';
import { DeleteRoleCommand } from '../commands/delete-role/delete-role.command';
import { DeleteRoleCommandHandler } from '../commands/delete-role/delete-role.command-handler';
import { UpdateRoleCommand } from '../commands/update-role/update-role.command';
import { UpdateRoleCommandHandler } from '../commands/update-role/update-role.command-handler';
import { UpdateRolePermissionsCommand } from '../commands/update-role-permissions/update-role-permissions.command';
import { UpdateRolePermissionsCommandHandler } from '../commands/update-role-permissions/update-role-permissions.command-handler';
import { AuthzVersionRepository } from '../database/authz-version.repository';
import { RoleOrmEntity } from '../database/role.orm-entity';
import { RoleRepository } from '../database/role.repository';
import { RoleMapper } from '../database/roles.mapper';
import { RoleEntity } from '../domain/role.entity';
import { roleGrantPolicyFake } from './roles-collaborators.spec-support';

/**
 * The commands that edit a role, on the real repository and Postgres, with
 * another edit landing between a command's read and its write. A description
 * written with the permissions its stale copy held would hand back what was
 * just revoked, under a new cache version that makes every replica read it.
 * Who may make each edit is `role-grant.policy.spec.ts`; here everyone may.
 */
describe('writes to a role (integration)', () => {
  const READ = /FROM "role"/;
  const READ_SESSIONS: PermissionDefinition = { action: 'read', subject: 'Session' };
  const DELETE_SESSIONS: PermissionDefinition = { action: 'delete', subject: 'Session' };
  const MANAGE_ALL: PermissionDefinition = { action: 'manage', subject: 'all' };

  let writes: InterleavedWrites;
  let organizationId: OrganizationId;
  let roleId: string;

  beforeAll(async () => {
    writes = await InterleavedWrites.open([RoleOrmEntity]);
  }, 180000);

  afterAll(async () => {
    await writes?.close();
  });

  beforeEach(async () => {
    organizationId = newId();
    await writes.rival.query(
      `INSERT INTO "organization" ("id", "name", "slug") VALUES ($1, 'Acme', $2)`,
      [organizationId, `acme-${organizationId}`],
    );
    roleId = await seedRole({ permissions: [READ_SESSIONS, DELETE_SESSIONS] });
  });

  async function seedRole(role: {
    permissions: PermissionDefinition[];
    isSystem?: boolean;
  }): Promise<string> {
    const id = randomUUID();
    await writes.rival.query(
      `INSERT INTO "role" ("id", "name", "description", "organizationId", "isSystem", "permissions")
       VALUES ($1, $2, 'Reviews', $3, $4, $5)`,
      [
        id,
        `reviewer-${id}`,
        role.isSystem ? null : organizationId,
        role.isSystem ?? false,
        JSON.stringify(role.permissions),
      ],
    );
    return id;
  }

  function commandsOn(on: DataSource) {
    const roles = new RoleRepository(
      on.getRepository(RoleOrmEntity),
      new RoleMapper(),
      new OutboxService(on),
    );
    const everyone = roleGrantPolicyFake({
      assertGrantable: async () => undefined,
      assertCanModify: async () => undefined,
      assertCanCreateGlobal: async () => undefined,
    });
    return {
      create: (
        name: string,
        scope: { organizationId: OrganizationId | null } = { organizationId },
      ) =>
        new CreateRoleCommandHandler(roles, everyone).execute(
          new CreateRoleCommand({
            name,
            ...scope,
            global: scope.organizationId === null,
            permissions: [READ_SESSIONS],
          }),
        ),
      update: (props: { description?: string; permissions?: PermissionDefinition[] }) =>
        new UpdateRoleCommandHandler(roles, everyone, systemClock).execute(
          new UpdateRoleCommand({ roleId, ...props }),
        ),
      setPermissions: (permissions: PermissionDefinition[]) =>
        new UpdateRolePermissionsCommandHandler(roles, everyone, systemClock).execute(
          new UpdateRolePermissionsCommand({ roleId, permissions }),
        ),
      remove: () =>
        new DeleteRoleCommandHandler(roles, everyone).execute(new DeleteRoleCommand({ roleId })),
    };
  }

  const subject = () => commandsOn(writes.subject);
  const rival = () => commandsOn(writes.rival);

  const row = async (): Promise<Record<string, unknown> | undefined> =>
    (await writes.rival.query(`SELECT * FROM "role" WHERE "id" = $1`, [roleId]))[0];

  const versions = () => new AuthzVersionRepository(writes.rival).read(null, organizationId);
  const bumpsSince = async (before: string | null) =>
    Number((await versions()).organization) - Number(before);

  // Breaks when the write goes by id alone: a caller handed the wrong scope
  // would change or remove another organization's role.
  it.each([null, newId<OrganizationId>()])(
    'touches no role outside the scope it is handed (%s)',
    async (elsewhere) => {
      const roles = new RoleRepository(
        writes.subject.getRepository(RoleOrmEntity),
        new RoleMapper(),
        new OutboxService(writes.subject),
      );
      const before = await row();
      const found = (await roles.findOneById(roleId)).unwrap();
      const misplaced = RoleEntity.create({
        id: roleId,
        props: { ...found.getProps(), organizationId: elsewhere },
      });

      expect(
        (
          await roles.edit({ id: roleId, organizationId: elsewhere }, () => {
            throw new Error('it was read');
          })
        ).isNone(),
      ).toBe(true);
      expect(await roles.delete(misplaced)).toBe(false);

      expect(await row()).toEqual(before);
    },
  );

  // After its first read, and after the read its write is decided on.
  describe.each([0, 1])('with the other edit after %i more read(s)', (skip) => {
    it('a new description does not restore a permission removed meanwhile', async () => {
      const before = (await versions()).organization;

      await writes.during(() => subject().update({ description: 'Reviews pull requests' }), {
        after: READ,
        skip,
        write: () => rival().setPermissions([READ_SESSIONS]),
      });

      expect(await row()).toMatchObject({
        description: 'Reviews pull requests',
        permissions: [READ_SESSIONS],
      });
      expect(await bumpsSince(before)).toBe(2);
    });

    it('new permissions do not restore the description they were read with', async () => {
      const before = (await versions()).organization;

      await writes.during(() => subject().setPermissions([READ_SESSIONS]), {
        after: READ,
        skip,
        write: () => rival().update({ description: 'Reviews pull requests' }),
      });

      expect(await row()).toMatchObject({
        description: 'Reviews pull requests',
        permissions: [READ_SESSIONS],
      });
      expect(await bumpsSince(before)).toBe(2);
    });
  });

  it('does not bring back a role deleted meanwhile', async () => {
    const before = (await versions()).organization;

    const edit = writes.during(() => subject().update({ description: 'Back again' }), {
      after: READ,
      write: () => rival().remove(),
    });

    await expect(edit).rejects.toMatchObject({ code: 'ROLE_001' });
    expect(await row()).toBeUndefined();
    expect(await writes.eventsOf(roleId)).toEqual(['RoleDeletedDomainEvent']);
    // The deletion's alone: the refused edit changed nothing to invalidate.
    expect(await bumpsSince(before)).toBe(1);
  });

  it('lets an edit under way finish before the role is deleted', async () => {
    const before = (await versions()).organization;

    // Past the unlocked read, so the deletion arrives while the edit holds the
    // role and has yet to bump: a deletion that bumped first would deadlock it.
    await writes.during(() => subject().setPermissions([READ_SESSIONS]), {
      after: READ,
      skip: 1,
      write: () => rival().remove(),
    });

    expect(await row()).toBeUndefined();
    expect(await writes.eventsOf(roleId)).toEqual(['RoleDeletedDomainEvent']);
    expect(await bumpsSince(before)).toBe(2);
  });

  it('announces and invalidates one deletion once when two race', async () => {
    const before = (await versions()).organization;

    await writes.during(() => subject().remove(), {
      after: READ,
      write: () => rival().remove(),
    });

    expect(await row()).toBeUndefined();
    expect(await writes.eventsOf(roleId)).toEqual(['RoleDeletedDomainEvent']);
    expect(await bumpsSince(before)).toBe(1);
  });

  it('judges the admin lockout on the role as it is, not as it was read', async () => {
    roleId = await seedRole({ isSystem: true, permissions: [READ_SESSIONS] });
    const { catalog } = await versions();

    const edit = writes.during(() => subject().setPermissions([DELETE_SESSIONS]), {
      after: READ,
      write: () => rival().setPermissions([MANAGE_ALL]),
    });

    await expect(edit).rejects.toMatchObject({ code: 'ROLE_004' });
    expect(await row()).toMatchObject({ permissions: [MANAGE_ALL] });
    expect(Number((await versions()).catalog) - Number(catalog)).toBe(1);
  });

  /** Runs `work` while no organization's version can move. */
  async function whileNoVersionMoves(work: () => Promise<void>): Promise<void> {
    await writes.rival.query(
      `ALTER TABLE "organization" ADD CONSTRAINT "refuse_all" CHECK (false) NOT VALID`,
    );
    try {
      await work();
    } finally {
      await writes.rival.query(`ALTER TABLE "organization" DROP CONSTRAINT "refuse_all"`);
    }
  }

  it('undoes the edit when the version that covers it cannot be bumped', async () => {
    const before = await row();

    await whileNoVersionMoves(async () => {
      await expect(subject().setPermissions([READ_SESSIONS])).rejects.toThrow(/refuse_all/);
    });

    expect(await row()).toEqual(before);
  });

  it('creates a role and moves its organization’s version once', async () => {
    const before = (await versions()).organization;

    roleId = await subject().create('auditor');

    expect(await row()).toMatchObject({ name: 'auditor', organizationId, isSystem: false });
    expect(await bumpsSince(before)).toBe(1);
  });

  it.each([
    { where: 'in an organization', global: false, constraint: 'UQ_role_org_name' },
    { where: 'among the global roles', global: true, constraint: 'UQ_role_global_name' },
  ])('refuses a name another create takes meanwhile $where', async ({ global, constraint }) => {
    const scope = { organizationId: global ? null : organizationId };
    const name = `auditor-${randomUUID()}`;

    // Past the name check, so only the constraint can refuse the second role.
    const create = writes.during(() => subject().create(name, scope), {
      after: READ,
      write: () => rival().create(name, scope),
    });

    await expect(create).rejects.toMatchObject({
      code: 'ROLE_002',
      cause: { driverError: { constraint } },
    });
    await expect(
      writes.rival.query(`SELECT "organizationId" FROM "role" WHERE "name" = $1`, [name]),
    ).resolves.toEqual([scope]);
  });

  it('leaves no role behind when the version that covers it cannot be bumped', async () => {
    await whileNoVersionMoves(async () => {
      await expect(subject().create('auditor')).rejects.toThrow(/refuse_all/);
    });

    await expect(
      writes.rival.query(`SELECT "name" FROM "role" WHERE "organizationId" = $1 AND "name" = $2`, [
        organizationId,
        'auditor',
      ]),
    ).resolves.toEqual([]);
  });
});
