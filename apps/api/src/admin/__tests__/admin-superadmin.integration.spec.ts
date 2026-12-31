import { randomUUID } from 'node:crypto';
import {
  type CredentialApi,
  credentialFlows,
  startCredentialApi,
  stopCredentialApi,
} from '../../auth/__tests__/credential-flows.spec-support';
import type { SessionCachePort } from '../../auth/application/session-cache.port';
import { SESSION_CACHE } from '../../auth/auth.di-tokens';

/**
 * An `admin` acting on a superadmin's account, through every door. Regression:
 * the admin plugin checks what the caller may do and never to whom, so an
 * `admin` could set a superadmin's password, or read their session tokens, and
 * sign in with the rights that are kept from an `admin`.
 */
describe('A superadmin’s account (integration)', () => {
  let api: CredentialApi;
  const { call, signUp } = credentialFlows(() => api);
  type Account = Awaited<ReturnType<typeof signUp>>;
  let admin: Account;
  let superadmin: Account;

  const withRole = async (email: string, role: string): Promise<Account> => {
    const account = await signUp(email);
    await api.dataSource.query(`UPDATE "user" SET "role" = $1 WHERE "id" = $2`, [role, account.id]);
    await api.app.get<SessionCachePort>(SESSION_CACHE).refreshUser(account.id);
    return account;
  };

  /** Straight to Better Auth's own routes, which the façade does not stand in front of. */
  const raw = async (path: string, as: Account, body: object) => {
    const answer = await fetch(`${api.baseUrl}/api/auth/admin/${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${as.sessionToken}` },
      body: JSON.stringify(body),
    });
    return { status: answer.status, body: (await answer.json()) as { code?: string } };
  };

  const stateOf = async (id: string) => ({
    roles: await api.dataSource.query(`SELECT "roleId" FROM "user_role" WHERE "userId" = $1`, [id]),
    user: await api.dataSource.query(
      `SELECT "name", "email", "role", "banned" FROM "user" WHERE "id" = $1`,
      [id],
    ),
    account: await api.dataSource.query(`SELECT "password" FROM "account" WHERE "userId" = $1`, [
      id,
    ]),
    sessions: await api.dataSource.query(`SELECT "id" FROM "session" WHERE "userId" = $1`, [id]),
  });

  const newPassword = 'Another-test-password-2';

  beforeAll(async () => {
    api = await startCredentialApi();
    admin = await withRole('plain-admin@example.com', 'admin');
    superadmin = await withRole('the-superadmin@example.com', 'user,superadmin');
  }, 180000);

  afterAll(() => stopCredentialApi(api));

  it('is refused to an admin on every route of the façade, and does not change', async () => {
    const before = await stateOf(superadmin.id);
    const user = `/api/v1/admin/users/${superadmin.id}`;
    const attempts: [string, string, object?][] = [
      ['DELETE', user],
      ['PATCH', user, { name: 'Renamed' }],
      ['POST', `${user}/ban`, {}],
      ['POST', `${user}/unban`],
      ['POST', `${user}/set-password`, { newPassword }],
      ['POST', `${user}/revoke-sessions`],
      ['POST', `${user}/sessions/revoke`, { sessionId: before.sessions[0].id }],
    ];

    for (const [method, path, body] of attempts) {
      const answer = await call(path, { method, token: admin.sessionToken, body });
      expect({ method, path, status: answer.status, code: answer.body?.code }).toEqual({
        method,
        path,
        status: 403,
        code: 'ADMIN_010',
      });
    }
    const own = `/api/v1/users/${superadmin.id}`;
    const ofUsers: [string, string, object?][] = [
      ['DELETE', own],
      ['PATCH', own, { firstName: 'Renamed' }],
      ['PUT', `${own}/roles`, { roleIds: [] }],
    ];
    for (const [method, path, body] of ofUsers) {
      expect(await call(path, { method, token: admin.sessionToken, body })).toMatchObject({
        status: 403,
        body: { code: 'USER_005' },
      });
    }
    expect(await stateOf(superadmin.id)).toEqual(before);
  });

  it('is refused to an admin on the identity provider’s own routes too', async () => {
    const before = await stateOf(superadmin.id);
    const userId = superadmin.id;
    const [{ token }] = await api.dataSource.query(
      `SELECT "token" FROM "session" WHERE "userId" = $1`,
      [userId],
    );
    const attempts: [string, object][] = [
      ['set-user-password', { userId, newPassword }],
      // Its body is coerced to a string, so this names the same account.
      ['set-user-password', { userId: [userId.toUpperCase()], newPassword }],
      ['update-user', { userId, data: { email: 'taken-over@example.com' } }],
      ['ban-user', { userId }],
      ['unban-user', { userId }],
      // Answers with the sessions' tokens, each of which signs in.
      ['list-user-sessions', { userId }],
      ['revoke-user-sessions', { userId }],
      ['revoke-user-session', { sessionToken: token }],
    ];

    for (const [path, body] of attempts) {
      const answer = await raw(path, admin, body);
      expect({ path, status: answer.status, code: answer.body.code }).toEqual({
        path,
        status: 403,
        code: 'SUPERADMIN_PROTECTED',
      });
    }
    expect(await stateOf(superadmin.id)).toEqual(before);
  });

  // Regression: the plugin stored the id it was sent, so an `admin` could make
  // an account under one that `BETTER_AUTH_ADMIN_USER_IDS` still names after its
  // own was deleted, and sign in as a break-glass superadmin.
  it('cannot be made again by an admin who chooses an account’s id', async () => {
    const id = randomUUID();
    const person = await signUp('keeps-their-id@example.com');
    const create = (email: string, data: object) =>
      raw('create-user', admin, {
        email,
        password: newPassword,
        name: 'Made',
        data: { firstName: 'Made', lastName: 'Here', ...data },
      });

    const refused = { status: 400, body: { code: 'ACCOUNT_ID_NOT_SETTABLE' } };
    expect(await create('chosen-id@example.com', { id })).toMatchObject(refused);
    expect(await raw('update-user', admin, { userId: person.id, data: { id } })).toMatchObject(
      refused,
    );
    expect(
      await api.dataSource.query(`SELECT "id" FROM "user" WHERE "id" = $1 OR "email" = $2`, [
        id,
        'chosen-id@example.com',
      ]),
    ).toEqual([]);

    expect((await create('given-id@example.com', {})).status).toBe(200);
  });

  it('keeps its rights whatever an admin writes into a role it holds', async () => {
    const deny = { action: 'manage', subject: 'all', inverted: true };
    const [{ organizationId }] = await api.dataSource.query(
      `SELECT "organizationId" FROM "member" WHERE "userId" = $1`,
      [superadmin.id],
    );
    // A role of its own workspace, given before it was promoted.
    await api.dataSource.query(
      `WITH "held" AS (
         INSERT INTO "role" ("id", "name", "permissions", "organizationId")
         VALUES (gen_random_uuid(), 'crew', $1::jsonb, $2) RETURNING "id")
       INSERT INTO "user_role" ("userId", "roleId", "organizationId")
       SELECT $3, "id", $2 FROM "held"`,
      [JSON.stringify([deny]), organizationId, superadmin.id],
    );
    const roles: { id: string; name: string; permissions: object[] }[] = await api.dataSource.query(
      `SELECT "id", "name", "permissions" FROM "role"
        WHERE "organizationId" IS NULL AND "name" IN ('superadmin', 'user')`,
    );
    const denyIn = (name: string, as: Account) => {
      const role = roles.find((found) => found.name === name);
      return call(`/api/v1/roles/${role?.id}/permissions`, {
        method: 'PUT',
        token: as.sessionToken,
        body: { permissions: [...(role?.permissions ?? []), deny] },
      });
    };

    try {
      expect(await denyIn('superadmin', admin)).toMatchObject({
        status: 403,
        body: { code: 'ROLE_009' },
      });
      // This one takes the API from everybody else, the admin included.
      expect((await denyIn('user', admin)).status).toBe(200);
      expect((await call('/api/v1/users', { token: admin.sessionToken })).status).toBe(403);

      expect((await call('/api/v1/users', { token: superadmin.sessionToken })).status).toBe(200);
    } finally {
      for (const { id, permissions } of roles) {
        const restored = await call(`/api/v1/roles/${id}/permissions`, {
          method: 'PUT',
          token: superadmin.sessionToken,
          body: { permissions },
        });
        expect(restored.status, JSON.stringify(restored.body)).toBe(200);
      }
    }
  });

  it('can still be changed by another superadmin, and an admin can still change others', async () => {
    const other = await withRole('second-superadmin@example.com', 'superadmin');
    const person = await signUp('a-person@example.com');

    for (const [as, target] of [
      [superadmin, other],
      [admin, person],
    ]) {
      const password = await call(`/api/v1/admin/users/${target.id}/set-password`, {
        method: 'POST',
        token: as.sessionToken,
        body: { newPassword },
      });
      expect(password.status, JSON.stringify(password.body)).toBeLessThan(300);
      const removed = await call(`/api/v1/admin/users/${target.id}`, {
        method: 'DELETE',
        token: as.sessionToken,
      });
      expect(removed.status, JSON.stringify(removed.body)).toBe(200);
    }
  });
});
