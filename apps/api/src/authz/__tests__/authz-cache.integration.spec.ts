import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import { Test } from '@nestjs/testing';
import { CacheService } from '@oppenheimer/backend-cache';
import { newId } from '@oppenheimer/backend-ddd';
import type { OrganizationId, PermissionDefinition, UserId } from '@oppenheimer/shared';
import type Redis from 'ioredis';
import { DataSource } from 'typeorm';
import { testId } from '../../__tests__/ids.spec-support';
import { useTestDatabase, useTestRedis } from '../../__tests__/integration-services';
import type { SessionCachePort } from '../../auth/application/session-cache.port';
import { SESSION_CACHE } from '../../auth/auth.di-tokens';
import { REDIS_CLIENT } from '../../redis/redis.di-tokens';

/**
 * The authorization cache against a real Postgres and Redis: how many queries a
 * guarded request costs, and that every writer that changes effective
 * permissions is visible on the very next request. Queries are counted through
 * TypeORM's logger, filtered to the tables authorization reads; Better Auth's
 * `getSession` runs on its own `pg` pool and is the same before and after.
 *
 * The route is `GET /v1/projects` (`ApiAuthGuard`, `PoliciesGuard`,
 * `AccessScopeInterceptor`, `read Project`), which the workspace owner can read
 * and a plain account cannot.
 */
describe('authorization cache (integration)', () => {
  let app: INestApplication;
  let baseUrl: string;
  let dataSource: DataSource;
  let commandBus: CommandBus;

  /** Every SQL statement TypeORM ran, while recording. */
  let recorded: string[] | null = null;

  let user: { id: UserId; token: string; workspaceId: OrganizationId };

  beforeAll(async () => {
    await useTestDatabase();
    await useTestRedis();

    process.env.BETTER_AUTH_SECRET = 'integration-test-secret-value-32-chars';

    const { AppModule } = await import('../../app.module');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication({ bodyParser: false });

    const { VersioningType } = await import('@nestjs/common');
    const { SanitizePipe } = await import('@oppenheimer/backend-core');
    const { ZodValidationPipe } = await import('nestjs-zod');
    app.setGlobalPrefix('api');
    app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
    app.useGlobalPipes(new SanitizePipe(), new ZodValidationPipe());

    await app.listen(0);
    baseUrl = (await app.getUrl()).replace('[::1]', '127.0.0.1');
    dataSource = moduleRef.get(DataSource);
    commandBus = moduleRef.get(CommandBus);

    // Record every statement TypeORM sends, whatever `logging` says: the query
    // runner calls `logQuery` unconditionally and the logger decides.
    const logger = dataSource.logger;
    const logQuery = logger.logQuery.bind(logger);
    logger.logQuery = (query, parameters, queryRunner) => {
      recorded?.push(query);
      return logQuery(query, parameters, queryRunner);
    };

    user = await signUp(`owner-${randomUUID().slice(0, 8)}@example.com`);
  }, 180000);

  afterAll(async () => {
    await app?.close();
  });

  /** Sign up, then wait for sign-up's personal workspace to reach the session. */
  async function signUp(email: string): Promise<typeof user> {
    const response = await fetch(`${baseUrl}/api/auth/sign-up/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email,
        password: 'Integration-test-password-1',
        name: 'Integration Owner',
        firstName: 'Integration',
        lastName: 'Owner',
      }),
    });
    expect(response.ok).toBe(true);
    const token = response.headers.get('set-auth-token') as string;
    const { user: created } = (await response.json()) as { user: { id: UserId } };

    // Provisioning runs after sign-up commits, and moves the open session into
    // the workspace it creates.
    let workspaceId = testId<OrganizationId>('');
    await vi.waitFor(
      async () => {
        const [row] = await dataSource.query(
          `SELECT "activeOrganizationId" FROM "session" WHERE "userId" = $1`,
          [created.id],
        );
        expect(row?.activeOrganizationId).toBeTruthy();
        workspaceId = row.activeOrganizationId;
      },
      { timeout: 15000, interval: 100 },
    );
    return { id: created.id, token, workspaceId };
  }

  /** Point the caller's session at `organizationId`: the request's tenant. */
  async function actIn(organizationId: OrganizationId) {
    await dataSource.query(`UPDATE "session" SET "activeOrganizationId" = $1 WHERE "userId" = $2`, [
      organizationId,
      user.id,
    ]);
    // Written behind Better Auth's back, so do what the application's own
    // writers do: bring the cached copy of the session along.
    await app.get<SessionCachePort>(SESSION_CACHE).refreshUser(user.id);
  }

  async function newOrganization(): Promise<OrganizationId> {
    const id = newId<OrganizationId>();
    await dataSource.query(
      `INSERT INTO "organization" ("id", "name", "slug") VALUES ($1, 'Acme', $2)`,
      [id, `acme-${id.slice(0, 8)}`],
    );
    return id;
  }

  const listProjects = async () =>
    (
      await fetch(`${baseUrl}/api/v1/projects`, {
        headers: { accept: 'application/json', authorization: `Bearer ${user.token}` },
      })
    ).status;

  /** The authorization tables each recorded statement reads. */
  const TABLES = {
    versions: /"role_catalog_version"/,
    user_role: /(FROM|JOIN)\s+"user_role"/i,
    role: /(FROM|JOIN)\s+"role"/i,
    teamMember: /(FROM|JOIN)\s+"teamMember"/i,
    team: /(FROM|JOIN)\s+"team"/i,
    access_grant: /(FROM|JOIN)\s+"access_grant"/i,
  } as const;

  async function counting(work: () => Promise<unknown>) {
    recorded = [];
    await work();
    const statements = recorded;
    recorded = null;
    const authz = statements.filter((sql) => Object.values(TABLES).some((re) => re.test(sql)));
    const byTable = Object.fromEntries(
      Object.entries(TABLES).map(([name, re]) => [
        name,
        authz.filter((sql) => re.test(sql)).length,
      ]),
    ) as Record<keyof typeof TABLES, number>;
    return { total: authz.length, ...byTable };
  }

  const permissionsOf = async (name: string) =>
    (
      await dataSource.query(
        `SELECT "id", "permissions" FROM "role" WHERE "name" = $1 AND "organizationId" IS NULL`,
        [name],
      )
    )[0] as { id: string; permissions: PermissionDefinition[] };

  describe('queries per guarded request', () => {
    beforeAll(async () => {
      await actIn(user.workspaceId);
      // Drop only the cached role sets: the cache has no flush, because its
      // database also holds queued jobs and rate-limit counters.
      const redis = app.get<Redis>(REDIS_CLIENT);
      const cached = await redis.keys('cache:authz:roles:*');
      if (cached.length > 0) await redis.unlink(...cached);
    });

    it('reads user_role once cold, and not at all warm', async () => {
      let status = 0;
      const cold = await counting(async () => {
        status = await listProjects();
      });
      expect(status).toBe(200);
      const warm = await counting(async () => {
        status = await listProjects();
      });
      expect(status).toBe(200);

      console.info('authz queries per GET /v1/projects', { cold, warm });

      // Cold: the versions, the role set (user_role + role), the platform role
      // snapshot (role), then the team join and the grants.
      expect(cold.user_role).toBe(1);
      // Warm: one query in the guard (the versions), two in the interceptor.
      expect(warm).toEqual({
        total: 3,
        versions: 1,
        user_role: 0,
        role: 0,
        teamMember: 1,
        team: 1,
        access_grant: 1,
      });
    });
  });

  describe('every writer is visible on the next request', () => {
    let organizationId: OrganizationId;

    const readProjects: PermissionDefinition[] = [
      {
        action: 'read',
        subject: 'Project',
        // biome-ignore lint/suspicious/noTemplateCurlyInString: a stored condition placeholder
        conditions: { organizationId: '${activeOrganizationId}' },
      },
    ];

    beforeEach(async () => {
      // An organization the caller holds nothing in: only their global roles
      // apply, and `user` does not read projects.
      organizationId = await newOrganization();
      await actIn(organizationId);
      expect(await listProjects()).toBe(403);
    });

    async function orgRoleHeld(permissions: PermissionDefinition[]) {
      const { CreateRoleCommand } = await import(
        '../../roles/commands/create-role/create-role.command'
      );
      const { AssignUserRolesCommand } = await import(
        '../../roles/commands/assign-user-roles/assign-user-roles.command'
      );
      const roleId = await commandBus.execute(
        new CreateRoleCommand({
          name: `reviewer-${randomUUID().slice(0, 8)}`,
          permissions: permissions,
          organizationId,
        }),
      );
      await commandBus.execute(
        new AssignUserRolesCommand({
          userId: user.id,
          roleIds: [roleId as string],
          organizationId,
        }),
      );
      return roleId as string;
    }

    it('an org role losing a permission', async () => {
      const roleId = await orgRoleHeld(readProjects);
      expect(await listProjects()).toBe(200);
      expect(await listProjects()).toBe(200); // warm

      const { UpdateRolePermissionsCommand } = await import(
        '../../roles/commands/update-role-permissions/update-role-permissions.command'
      );
      await commandBus.execute(
        new UpdateRolePermissionsCommand({ roleId, permissions: [], organizationId }),
      );

      expect(await listProjects()).toBe(403);
    });

    it('an org role deleted', async () => {
      const roleId = await orgRoleHeld(readProjects);
      expect(await listProjects()).toBe(200);

      const { DeleteRoleCommand } = await import(
        '../../roles/commands/delete-role/delete-role.command'
      );
      await commandBus.execute(new DeleteRoleCommand({ roleId, organizationId }));

      expect(await listProjects()).toBe(403);
    });

    it('a member removed, then given a membership role', async () => {
      await orgRoleHeld(readProjects);
      expect(await listProjects()).toBe(200);

      const { USER_ROLE_REPOSITORY } = await import('../../roles/roles.di-tokens');
      const userRoles = app.get(USER_ROLE_REPOSITORY);
      await userRoles.setRolesForUser(user.id, [], organizationId);
      expect(await listProjects()).toBe(403);

      const owner = await permissionsOf('owner');
      await userRoles.replaceMembershipRole(user.id, organizationId, owner.id);
      expect(await listProjects()).toBe(200);
    });

    it('a global role edited, seen by this process and by another replica', async () => {
      const { AbilityFactory } = await import('../../roles/application/ability.factory');
      const { GlobalRoleRegistry } = await import('../../roles/application/global-role.registry');
      const { AUTHZ_VERSION_REPOSITORY, ROLE_REPOSITORY, USER_ROLE_REPOSITORY } = await import(
        '../../roles/roles.di-tokens'
      );
      // Another replica: its own factory and its own snapshot of global roles.
      const replica = new AbilityFactory(
        app.get(USER_ROLE_REPOSITORY),
        app.get(AUTHZ_VERSION_REPOSITORY),
        new GlobalRoleRegistry(app.get(ROLE_REPOSITORY)),
        app.get(CacheService),
      );
      const principal = { id: user.id, role: 'user' };
      const replicaCanRead = async () =>
        (await replica.createForUser(principal, { organizationId })).can('read', 'Project');
      expect(await replicaCanRead()).toBe(false);

      const { UpdateRolePermissionsCommand } = await import(
        '../../roles/commands/update-role-permissions/update-role-permissions.command'
      );
      const role = await permissionsOf('user');
      await commandBus.execute(
        new UpdateRolePermissionsCommand({
          roleId: role.id,
          permissions: [...role.permissions, ...readProjects],
          organizationId: null,
        }),
      );

      try {
        expect(await listProjects()).toBe(200);
        expect(await replicaCanRead()).toBe(true);
      } finally {
        await commandBus.execute(
          new UpdateRolePermissionsCommand({
            roleId: role.id,
            permissions: role.permissions,
            organizationId: null,
          }),
        );
      }

      expect(await listProjects()).toBe(403);
      expect(await replicaCanRead()).toBe(false);
    });

    it('a global assignment replaced (`PUT /users/:id/roles` with no tenant)', async () => {
      const { CreateRoleCommand } = await import(
        '../../roles/commands/create-role/create-role.command'
      );
      const { AssignUserRolesCommand } = await import(
        '../../roles/commands/assign-user-roles/assign-user-roles.command'
      );
      const globalRoleId = (await commandBus.execute(
        new CreateRoleCommand({
          name: `global-reader-${randomUUID().slice(0, 8)}`,
          permissions: readProjects,
          organizationId: null,
          global: true,
        }),
      )) as string;
      const userRole = await permissionsOf('user');
      expect(await listProjects()).toBe(403); // warm, without it

      await commandBus.execute(
        new AssignUserRolesCommand({ userId: user.id, roleIds: [userRole.id, globalRoleId] }),
      );
      expect(await listProjects()).toBe(200);

      await commandBus.execute(
        new AssignUserRolesCommand({ userId: user.id, roleIds: [userRole.id] }),
      );
      expect(await listProjects()).toBe(403);
    });
  });

  describe('POST /v1/roles with no active organization', () => {
    /** A fresh account whose session points at no organization. */
    async function withoutTenant() {
      const account = await signUp(`no-tenant-${randomUUID().slice(0, 8)}@example.com`);
      await dataSource.query(
        `UPDATE "session" SET "activeOrganizationId" = NULL WHERE "userId" = $1`,
        [account.id],
      );
      await app.get<SessionCachePort>(SESSION_CACHE).refreshUser(account.id);
      return account;
    }

    const createRole = (token: string, name: string) =>
      fetch(`${baseUrl}/api/v1/roles`, {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'content-type': 'application/json',
          authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ name, permissions: [] }),
      });

    it('creates a global role for a platform admin', async () => {
      const admin = await withoutTenant();
      await dataSource.query(`UPDATE "user" SET "role" = 'admin' WHERE "id" = $1`, [admin.id]);
      await app.get<SessionCachePort>(SESSION_CACHE).refreshUser(admin.id);

      const name = `platform-${randomUUID().slice(0, 8)}`;
      const response = await createRole(admin.token, name);

      expect(response.status).toBe(201);
      const [row] = await dataSource.query(
        `SELECT "organizationId" FROM "role" WHERE "name" = $1`,
        [name],
      );
      expect(row).toEqual({ organizationId: null });
    });

    it('answers ROLE_008 to a role editor without manage all', async () => {
      const editor = await withoutTenant();
      const { CreateRoleCommand } = await import(
        '../../roles/commands/create-role/create-role.command'
      );
      const { AssignUserRolesCommand } = await import(
        '../../roles/commands/assign-user-roles/assign-user-roles.command'
      );
      const roleEditor = (await commandBus.execute(
        new CreateRoleCommand({
          name: `role-editor-${randomUUID().slice(0, 8)}`,
          permissions: [{ action: 'create', subject: 'Role' }],
          organizationId: null,
          global: true,
        }),
      )) as string;
      const userRole = await permissionsOf('user');
      await commandBus.execute(
        new AssignUserRolesCommand({ userId: editor.id, roleIds: [userRole.id, roleEditor] }),
      );

      const name = `tenantless-${randomUUID().slice(0, 8)}`;
      const response = await createRole(editor.token, name);

      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ code: 'ROLE_008' });
      expect(await dataSource.query(`SELECT 1 FROM "role" WHERE "name" = $1`, [name])).toHaveLength(
        0,
      );
    });
  });
});
