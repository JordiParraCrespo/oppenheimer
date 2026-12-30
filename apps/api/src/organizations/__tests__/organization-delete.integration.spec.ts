import { randomUUID } from 'node:crypto';
import {
  type CredentialApi,
  credentialFlows,
  startCredentialApi,
  stopCredentialApi,
} from '../../auth/__tests__/credential-flows.spec-support';
import { allowWhatsappChat } from '../../whatsapp/__tests__/whatsapp-chat-grant.spec-support';

/**
 * Deleting an organization through the running API. Regression: the provider
 * deleted the members and the invitations before the organization, which a
 * session's foreign key then kept, so a refused delete left an organization its
 * owner could not open.
 */
describe('Deleting an organization (integration)', () => {
  let api: CredentialApi;
  const { call, signUp } = credentialFlows(() => api);

  beforeAll(async () => {
    api = await startCredentialApi();
  }, 180000);

  afterAll(() => stopCredentialApi(api));

  /** An owner with their organization selected and an invitation out. */
  async function ownerOf(email: string) {
    const owner = await signUp(email);
    const [{ organizationId }] = await api.dataSource.query(
      `SELECT "organizationId" FROM "member" WHERE "userId" = $1`,
      [owner.id],
    );
    await api.dataSource.query(
      `INSERT INTO "invitation" ("id", "email", "role", "status", "organizationId", "inviterId", "expiresAt")
       VALUES ($1, 'invited@example.com', 'member', 'pending', $2, $3, now() + interval '1 day')`,
      [randomUUID(), organizationId, owner.id],
    );
    const selected = await call(`/api/v1/organizations/${organizationId}/set-active`, {
      method: 'POST',
      token: owner.sessionToken,
    });
    expect(selected.status, JSON.stringify(selected.body)).toBeLessThan(300);
    return { ...owner, organizationId: organizationId as string };
  }

  async function startSession(userId: string, organizationId: string) {
    await api.dataSource.query(
      `WITH "h" AS (
         INSERT INTO "host" ("ownerUserId", "name", "publicKey", "publicKeyFingerprint")
         VALUES ($1, 'devbox', 'key', $3) RETURNING "id"),
       "p" AS (
         INSERT INTO "project" ("organizationId", "name", "slug")
         VALUES ($2, 'P', 'p') RETURNING "id")
       INSERT INTO "work_session"
         ("organizationId", "projectId", "createdByUserId", "hostId", "name", "slug", "agent")
       SELECT $2, "p"."id", $1, "h"."id", 'work', 's-1', 'claude-code' FROM "h", "p"`,
      [userId, organizationId, randomUUID()],
    );
  }

  const stateOf = async (organizationId: string, userId: string) => {
    const [state] = await api.dataSource.query(
      `SELECT (SELECT count(*)::int FROM "organization" WHERE "id" = $1) AS "organizations",
              (SELECT count(*)::int FROM "member" WHERE "organizationId" = $1) AS "members",
              (SELECT count(*)::int FROM "invitation" WHERE "organizationId" = $1) AS "invitations",
              (SELECT count(*)::int FROM "session"
                WHERE "userId" = $2 AND "activeOrganizationId" = $1) AS "selectedBy"`,
      [organizationId, userId],
    );
    return state;
  };

  const remove = (organizationId: string, token: string) =>
    call(`/api/v1/organizations/${organizationId}`, { method: 'DELETE', token });

  it('is refused while it holds a session, and changes nothing', async () => {
    const owner = await ownerOf('holds-a-session@example.com');
    await startSession(owner.id, owner.organizationId);
    const before = await stateOf(owner.organizationId, owner.id);
    expect(before).toEqual({ organizations: 1, members: 1, invitations: 1, selectedBy: 1 });

    expect(await remove(owner.organizationId, owner.sessionToken)).toMatchObject({
      status: 409,
      body: { code: 'ORG_017' },
    });

    expect(await stateOf(owner.organizationId, owner.id)).toEqual(before);
    const read = await call(`/api/v1/organizations/${owner.organizationId}`, {
      token: owner.sessionToken,
    });
    expect(read.status, JSON.stringify(read.body)).toBe(200);
  });

  it('takes its members and invitations with it when it holds none', async () => {
    const owner = await ownerOf('holds-nothing@example.com');

    expect(await remove(owner.organizationId, owner.sessionToken)).toMatchObject({
      status: 200,
      body: { id: owner.organizationId },
    });

    expect(await stateOf(owner.organizationId, owner.id)).toEqual({
      organizations: 0,
      members: 0,
      invitations: 0,
      selectedBy: 0,
    });
  });

  // Regression: the grant holds its bot, and was only deleted with its number,
  // after the bot had been checked.
  it('takes a WhatsApp chat allowed for one bot with it', async () => {
    const owner = await ownerOf('allows-a-chat@example.com');
    await allowWhatsappChat(api.dataSource, {
      userId: owner.id,
      organizationId: owner.organizationId,
    });

    const removed = await remove(owner.organizationId, owner.sessionToken);

    expect(removed.status, JSON.stringify(removed.body)).toBe(200);
    expect(await stateOf(owner.organizationId, owner.id)).toMatchObject({ organizations: 0 });
  });

  it('is refused to a member who may not delete it, and to a stranger', async () => {
    const owner = await ownerOf('keeps-theirs@example.com');
    const member = await signUp('only-a-member@example.com');
    const stranger = await signUp('a-stranger@example.com');
    await api.dataSource.query(
      `INSERT INTO "member" ("id", "organizationId", "userId", "role") VALUES ($1, $2, $3, 'member')`,
      [randomUUID(), owner.organizationId, member.id],
    );

    for (const { sessionToken } of [member, stranger]) {
      expect((await remove(owner.organizationId, sessionToken)).status).toBe(403);
    }
    expect(await stateOf(owner.organizationId, owner.id)).toMatchObject({ organizations: 1 });
  });
});
