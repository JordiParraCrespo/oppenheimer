import { randomBytes, randomUUID } from 'node:crypto';
import type { OrganizationId, UserId } from '@oppenheimer/shared';
import {
  type CredentialApi,
  credentialFlows,
  startCredentialApi,
  stopCredentialApi,
} from '../../auth/__tests__/credential-flows.spec-support';
import type { SessionCachePort } from '../../auth/application/session-cache.port';
import { SESSION_CACHE } from '../../auth/auth.di-tokens';
import { allowWhatsappChat } from '../../whatsapp/__tests__/whatsapp-chat-grant.spec-support';

/**
 * `DELETE /v1/admin/users/:id` through the whole app. Regression: it went to
 * Better Auth's `removeUser`, which deletes the sign-ins and then the row in
 * separate writes, so an account that had started a session or connected
 * GitHub answered 502 and was left with nobody able to sign in to it.
 */
describe('Admin delete-user (integration)', () => {
  let api: CredentialApi;
  const { call, signUp } = credentialFlows(() => api);
  let admin: Awaited<ReturnType<typeof signUp>>;
  let lastGithubInstallationId = 0;

  beforeAll(async () => {
    api = await startCredentialApi();
    admin = await signUp('deletes-accounts@example.com');
    await api.dataSource.query(`UPDATE "user" SET "role" = 'admin' WHERE "id" = $1`, [admin.id]);
    await api.app.get<SessionCachePort>(SESSION_CACHE).refreshUser(admin.id);
  }, 180000);

  afterAll(() => stopCredentialApi(api));

  const remove = (id: string) =>
    call(`/api/v1/admin/users/${id}`, { method: 'DELETE', token: admin.sessionToken });

  const countOf = async (table: string, column: string, id: string): Promise<number> => {
    const [row] = await api.dataSource.query(
      `SELECT count(*)::int AS n FROM "${table}" WHERE "${column}" = $1`,
      [id],
    );
    return row.n;
  };

  const workspaceOf = async (userId: UserId): Promise<OrganizationId> => {
    const [row] = await api.dataSource.query(
      `SELECT "organizationId" FROM "member" WHERE "userId" = $1`,
      [userId],
    );
    return row.organizationId;
  };

  const connectGithub = (userId: UserId, organizationId: OrganizationId) =>
    api.dataSource.query(
      `INSERT INTO "github_installation"
         ("organizationId", "githubInstallationId", "accountLogin", "accountType",
          "repositorySelection", "installedByUserId")
       VALUES ($1, $2, 'acme', 'Organization', 'all', $3)`,
      [organizationId, ++lastGithubInstallationId, userId],
    );

  async function startSession(
    userId: UserId,
    organizationId: OrganizationId,
    startedBy = userId,
  ): Promise<void> {
    const [host] = await api.dataSource.query(
      `INSERT INTO "host" ("ownerUserId", "name", "publicKey", "publicKeyFingerprint")
       VALUES ($1, 'devbox', 'key', $2) RETURNING "id"`,
      [userId, randomBytes(32).toString('hex')],
    );
    const [project] = await api.dataSource.query(
      `INSERT INTO "project" ("organizationId", "name", "slug") VALUES ($1, 'P', 'p') RETURNING "id"`,
      [organizationId],
    );
    await api.dataSource.query(
      `INSERT INTO "work_session"
         ("organizationId", "projectId", "createdByUserId", "hostId", "name", "slug", "agent")
       VALUES ($1, $2, $3, $4, 'work', 's-1', 'claude-code')`,
      [organizationId, project.id, startedBy, host.id],
    );
  }

  it('deletes an account that started a session and connected GitHub, with its work', async () => {
    const owner = await signUp('has-work@example.com');
    const workspace = await workspaceOf(owner.id);
    await connectGithub(owner.id, workspace);
    await startSession(owner.id, workspace);

    const removed = await remove(owner.id);

    expect(removed.status, JSON.stringify(removed.body)).toBe(200);
    expect(removed.body).toEqual({ success: true });
    expect(await countOf('user', 'id', owner.id)).toBe(0);
    expect(await countOf('organization', 'id', workspace)).toBe(0);
    expect(await countOf('work_session', 'createdByUserId', owner.id)).toBe(0);
    expect((await call('/api/v1/users/me', { token: owner.sessionToken })).status).toBe(401);
  });

  // Regression: the grant holds its bot, and was only deleted with its number,
  // after the bot had been checked.
  it('deletes an account whose WhatsApp number answers a chat with one bot', async () => {
    const owner = await signUp('allows-a-chat@example.com');
    const workspace = await workspaceOf(owner.id);
    await allowWhatsappChat(api.dataSource, { userId: owner.id, organizationId: workspace });

    const removed = await remove(owner.id);

    expect(removed.status, JSON.stringify(removed.body)).toBe(200);
    expect(await countOf('organization', 'id', workspace)).toBe(0);
    expect(await countOf('whatsapp_chat_grant', 'organizationId', workspace)).toBe(0);
  });

  it.each([
    [
      'a session',
      (userId: UserId, organizationId: OrganizationId) => startSession(userId, organizationId),
    ],
    ['a GitHub installation', connectGithub],
    [
      'a session on their host',
      (userId: UserId, organizationId: OrganizationId) =>
        startSession(userId, organizationId, admin.id),
    ],
  ])('refuses one that %s in another’s workspace names, and erases nothing', async (what, hold) => {
    const owner = await signUp(`${what.replaceAll(' ', '-')}@example.com`);
    const workspace = await workspaceOf(owner.id);
    const other = await signUp(`keeps-${what.replaceAll(' ', '-')}@example.com`);
    await hold(owner.id, await workspaceOf(other.id));

    expect(await remove(owner.id)).toMatchObject({ status: 409, body: { code: 'USER_004' } });

    expect(await countOf('organization', 'id', workspace)).toBe(1);
    expect(await countOf('account', 'userId', owner.id)).toBe(1);
    expect((await call('/api/v1/users/me', { token: owner.sessionToken })).status).toBe(200);
  });

  it('closes the identity provider’s own delete, which strips the sign-ins first', async () => {
    const owner = await signUp('raw-route@example.com');
    const answer = await fetch(`${api.baseUrl}/api/auth/admin/remove-user`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${admin.sessionToken}`,
      },
      body: JSON.stringify({ userId: owner.id }),
    });

    expect(answer.status).toBe(404);
    expect(await countOf('account', 'userId', owner.id)).toBe(1);
  });

  it('refuses an administrator their own account, and deletes nothing', async () => {
    for (const id of [admin.id, admin.id.toUpperCase()]) {
      expect(await remove(id)).toMatchObject({ status: 403, body: { code: 'ADMIN_004' } });
    }
    expect((await call('/api/v1/users/me', { token: admin.sessionToken })).status).toBe(200);
  });

  it('answers the admin catalog’s not-found for an account that does not exist', async () => {
    expect(await remove(randomUUID())).toMatchObject({
      status: 404,
      body: { code: 'ADMIN_001' },
    });
  });
});
