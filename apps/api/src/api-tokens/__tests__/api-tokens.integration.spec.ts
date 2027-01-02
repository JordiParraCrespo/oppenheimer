import type { INestApplication } from '@nestjs/common';
import { Duration, Time } from '@oppenheimer/backend-core';
import { newId } from '@oppenheimer/backend-ddd';
import type { OrganizationId, UserId } from '@oppenheimer/shared';
import type { DataSource } from 'typeorm';
import { z } from 'zod';
import { testId } from '../../__tests__/ids.spec-support';
import {
  type CredentialApi,
  credentialFlows,
  startCredentialApi,
  stopCredentialApi,
} from '../../auth/__tests__/credential-flows.spec-support';
import type { SessionCachePort } from '../../auth/application/session-cache.port';
import { SESSION_CACHE } from '../../auth/auth.di-tokens';
import type { ApiTokenRepositoryPort } from '../database/api-token.repository.port';

/** How long the outbox relay gets to deliver an event on a busy machine. */
const DELIVERY_TIMEOUT_MS = 5_000;

/**
 * This is the layer unit tests cannot reach: the migration's SQL, the guards
 * running in a real request pipeline, and the intersection of a token's scopes
 * with its owner's live roles. An OAuth grant and a password reset's take-back
 * are `auth/__tests__/oauth-grants.integration.spec.ts`; an administrator's
 * set-password is `admin/__tests__/admin-set-password.integration.spec.ts`.
 */
describe('API tokens & scopes (integration)', () => {
  let api: CredentialApi;
  let app: INestApplication;
  let baseUrl: string;
  let dataSource: DataSource;
  const { call, signUp, resetPassword } = credentialFlows(() => api);

  /** Signed-in owner of the tokens under test. */
  let user: { id: UserId; email: string; sessionToken: string };

  beforeAll(async () => {
    api = await startCredentialApi();
    ({ app, baseUrl, dataSource } = api);

    user = await signUp('owner@example.com');
  }, 180000);

  afterAll(() => stopCredentialApi(api));

  // --- helpers -------------------------------------------------------------

  async function mintToken(body: Record<string, unknown>) {
    const created = await call('/api/v1/tokens', {
      method: 'POST',
      token: user.sessionToken,
      body,
    });

    expect(created.status).toBe(201);
    return z
      .object({ id: z.string(), token: z.string(), scopes: z.array(z.string()) })
      .parse(created.body);
  }

  /** Give the owner a role carrying these permissions, replacing any previous. */
  async function grantOwnerPermissions(permissions: { action: string; subject: string }[]) {
    const roleId = '11111111-1111-4111-8111-111111111111';
    await dataSource.query('DELETE FROM "user_role" WHERE "userId" = $1', [user.id]);
    await dataSource.query('DELETE FROM "role" WHERE "id" = $1', [roleId]);
    await dataSource.query(
      `INSERT INTO "role" ("id", "name", "description", "isSystem", "permissions")
         VALUES ($1, 'integration', 'integration test role', false, $2::jsonb)`,
      [roleId, JSON.stringify(permissions)],
    );
    await dataSource.query('INSERT INTO "user_role" ("userId", "roleId") VALUES ($1, $2)', [
      user.id,
      roleId,
    ]);
    // The ability is the union of the join roles *and* the legacy `user.role`
    // column, so point that at the same role — otherwise the seeded `user`
    // role keeps granting permissions this helper claims to have removed.
    await dataSource.query('UPDATE "user" SET "role" = $1 WHERE "id" = $2', [
      'integration',
      user.id,
    ]);
    // Written behind the application's back, so bump what its writers would
    // (`authz-version.repository.ts`): a global role, the user's global
    // assignments, and the scoped ones the delete above removed. Without it the
    // cached role set from the previous test would still answer.
    await dataSource.query('UPDATE "role_catalog_version" SET "version" = "version" + 1');
    await dataSource.query(
      `INSERT INTO "user_role_version" ("userId", "version") VALUES ($1, 2)
       ON CONFLICT ("userId") DO UPDATE SET "version" = "user_role_version"."version" + 1`,
      [user.id],
    );
    await dataSource.query('UPDATE "organization" SET "roleVersion" = "roleVersion" + 1');
  }

  describe('migration', () => {
    it('creates the api_token table with the expected shape', async () => {
      const columns: {
        column_name: string;
        data_type: string;
        is_nullable: string;
      }[] = await dataSource.query(
        `SELECT column_name, data_type, is_nullable
             FROM information_schema.columns WHERE table_name = 'api_token'`,
      );
      const byName = new Map(columns.map((column) => [column.column_name, column]));

      expect(byName.get('tokenHash')?.data_type).toBe('character varying');
      expect(byName.get('scopes')?.data_type).toBe('jsonb');
      expect(byName.get('organizationIds')?.data_type).toBe('jsonb');
      expect(byName.get('organizationIds')?.is_nullable).toBe('YES');
      expect(byName.get('expiresAt')?.data_type).toBe('timestamp with time zone');
      expect(byName.get('revokedAt')?.is_nullable).toBe('YES');
    });

    it('makes the token digest unique, so a hash collision cannot be inserted twice', async () => {
      const indexes: { indexdef: string }[] = await dataSource.query(
        `SELECT indexdef FROM pg_indexes WHERE tablename = 'api_token'`,
      );
      expect(indexes.some((index) => /UNIQUE.*tokenHash/i.test(index.indexdef))).toBe(true);
    });

    it('cascades token deletion when the owner is deleted', async () => {
      const constraints: { delete_rule: string }[] = await dataSource.query(
        `SELECT rc.delete_rule
           FROM information_schema.referential_constraints rc
           JOIN information_schema.table_constraints tc
             ON tc.constraint_name = rc.constraint_name
          WHERE tc.table_name = 'api_token'`,
      );
      expect(constraints.every((constraint) => constraint.delete_rule === 'CASCADE')).toBe(true);
    });

    it('creates the Better Auth OAuth tables the MCP plugin needs', async () => {
      const tables: { table_name: string }[] = await dataSource.query(
        `SELECT table_name FROM information_schema.tables
          WHERE table_name IN ('oauthApplication', 'oauthAccessToken', 'oauthConsent')`,
      );
      expect(tables.map((table) => table.table_name).sort()).toEqual([
        'oauthAccessToken',
        'oauthApplication',
        'oauthConsent',
      ]);
    });

    it('grants the seeded user role permission over its own tokens', async () => {
      const [role]: { permissions: { action: string; subject: string }[] }[] =
        await dataSource.query(`SELECT permissions FROM "role" WHERE name = 'user'`);

      const tokenRules = role.permissions.filter((rule) => rule.subject === 'ApiToken');
      expect(tokenRules.map((rule) => rule.action).sort()).toEqual(['create', 'delete', 'read']);
    });

    it('leaves the user role holding its own tokens and its workspaces, and nothing else', async () => {
      // After the migrations the default role grants exactly this set: anything
      // else appearing here is a grant nobody decided to give a plain account.
      const [role]: {
        permissions: { action: string; subject: string; conditions?: unknown }[];
      }[] = await dataSource.query(`SELECT permissions FROM "role" WHERE name = 'user'`);

      expect(role.permissions.map((rule) => `${rule.action}:${rule.subject}`).sort()).toEqual([
        'create:ApiToken',
        'create:Organization',
        'delete:ApiToken',
        'manage:Host',
        'read:ApiToken',
        'read:Organization',
      ]);

      // The token rules stay scoped to the caller's own rows, and so does the
      // host rule — a host belongs to the person who paired it, so `manage Host`
      // is conditioned on `ownerUserId` exactly as `ApiToken` is on `userId`. The
      // workspace rules need no condition: Better Auth answers the read from the
      // caller's own memberships, and `create` is what lets a self-service
      // sign-up make its first workspace from onboarding.
      for (const rule of role.permissions.filter(
        (rule) => rule.subject === 'ApiToken' || rule.subject === 'Host',
      )) {
        expect(rule.conditions).toBeTruthy();
      }
      expect(role.permissions.some((rule) => rule.subject === 'Article')).toBe(false);
    });
  });

  describe('minting a token', () => {
    // These two are about the secret — returned once, stored as a digest — and
    // the scope on them is incidental. It is `tokens:read` because they mint as
    // a plain seeded user with no `grantOwnerPermissions` call ahead of them:
    // the seeded `user` role holds `read ApiToken` but not the unconditional
    // `read User`, so `users:read` would be refused with 403.
    it('returns the secret exactly once and never again', async () => {
      const created = await mintToken({
        name: 'read-only',
        scopes: ['tokens:read'],
      });
      expect(created.token).toMatch(/^oppenheimer_pat_/);

      const listed = await call('/api/v1/tokens', { token: user.sessionToken });
      const tokens = z.array(z.record(z.string(), z.unknown())).parse(listed.body);
      const mine = tokens.find((token) => token.id === created.id);

      expect(mine).toBeDefined();
      expect(JSON.stringify(mine)).not.toContain(created.token);
    });

    it('stores only a digest of the secret', async () => {
      const created = await mintToken({
        name: 'digest-check',
        scopes: ['tokens:read'],
      });
      const rows: { tokenHash: string }[] = await dataSource.query(
        'SELECT "tokenHash" FROM "api_token" WHERE "id" = $1',
        [created.id],
      );

      expect(rows[0].tokenHash).not.toBe(created.token);
      expect(rows[0].tokenHash).toMatch(/^[0-9a-f]{64}$/);
    });

    it('refuses scopes the creator does not hold', async () => {
      await grantOwnerPermissions([
        { action: 'read', subject: 'User' },
        { action: 'read', subject: 'ApiToken' },
        { action: 'create', subject: 'ApiToken' },
      ]);

      const refused = await call('/api/v1/tokens', {
        method: 'POST',
        token: user.sessionToken,
        body: { name: 'too-much', scopes: ['roles:write'] },
      });

      expect(refused.status).toBe(403);
      expect(refused.body?.code).toBe('TOKEN_002');
    });

    it('rejects a scope outside the catalog', async () => {
      const refused = await call('/api/v1/tokens', {
        method: 'POST',
        token: user.sessionToken,
        body: { name: 'bogus', scopes: ['nonsense:read'] },
      });

      expect(refused.status).toBe(400);
    });
  });

  describe('authenticating with a token', () => {
    beforeAll(async () => {
      await grantOwnerPermissions([
        { action: 'read', subject: 'User' },
        { action: 'delete', subject: 'User' },
        { action: 'read', subject: 'ApiToken' },
        { action: 'create', subject: 'ApiToken' },
        { action: 'delete', subject: 'ApiToken' },
      ]);
    });

    it('accepts a token carrying the required scope', async () => {
      const { token } = await mintToken({
        name: 'reader',
        scopes: ['users:read'],
      });
      const response = await call(`/api/v1/users/${user.id}`, { token });

      expect(response.status).toBe(200);
    });

    it('accepts the same token in the x-api-key header', async () => {
      const { token } = await mintToken({
        name: 'header-form',
        scopes: ['users:read'],
      });
      const response = await call(`/api/v1/users/${user.id}`, {
        headers: { 'x-api-key': token },
      });

      expect(response.status).toBe(200);
    });

    it('refuses a token missing the scope the route requires', async () => {
      const { token } = await mintToken({
        name: 'reader-only',
        scopes: ['users:read'],
      });
      const response = await call(`/api/v1/users/${user.id}`, {
        method: 'DELETE',
        token,
      });

      expect(response.status).toBe(403);
      expect(response.body?.code).toBe('TOKEN_005');
    });

    it('names the missing scope so the caller can fix it', async () => {
      const { token } = await mintToken({
        name: 'reader-msg',
        scopes: ['users:read'],
      });
      const response = await call(`/api/v1/users/${user.id}`, {
        method: 'DELETE',
        token,
      });

      expect(String(response.body?.detail)).toContain('users:write');
    });

    it('lets a write token through on a read route', async () => {
      const { token } = await mintToken({
        name: 'writer',
        scopes: ['users:write'],
      });
      const response = await call(`/api/v1/users/${user.id}`, { token });

      expect(response.status).toBe(200);
    });

    it('rejects an unknown token', async () => {
      const response = await call(`/api/v1/users/${user.id}`, {
        token: 'oppenheimer_pat_not-a-real-token',
      });

      expect(response.status).toBe(401);
      expect(response.body?.code).toBe('TOKEN_003');
    });

    it('rejects a request with no credential at all', async () => {
      const response = await call(`/api/v1/users/${user.id}`);
      expect(response.status).toBe(401);
    });
  });

  describe('scopes intersected with the owner’s roles', () => {
    it('refuses a scope the token holds once the owner loses the role behind it', async () => {
      await grantOwnerPermissions([
        { action: 'read', subject: 'User' },
        { action: 'read', subject: 'Role' },
        { action: 'read', subject: 'ApiToken' },
        { action: 'create', subject: 'ApiToken' },
      ]);
      const { token } = await mintToken({
        name: 'roles-reader',
        scopes: ['roles:read'],
      });

      expect((await call('/api/v1/roles', { token })).status).toBe(200);

      await grantOwnerPermissions([
        { action: 'read', subject: 'User' },
        { action: 'read', subject: 'ApiToken' },
        { action: 'create', subject: 'ApiToken' },
      ]);

      expect((await call('/api/v1/roles', { token })).status).toBe(403);
    });

    it('reports granted and effective scopes separately', async () => {
      await grantOwnerPermissions([
        { action: 'read', subject: 'User' },
        { action: 'read', subject: 'ApiToken' },
        { action: 'create', subject: 'ApiToken' },
      ]);
      const { token } = await mintToken({
        name: 'partly-inert',
        scopes: ['users:read'],
      });

      // Grant nothing but token management: users:read goes inert.
      await grantOwnerPermissions([
        { action: 'read', subject: 'ApiToken' },
        { action: 'create', subject: 'ApiToken' },
      ]);

      const response = await call('/api/v1/me/credential', { token });
      expect(response.status).toBe(200);
      expect(response.body?.kind).toBe('api-token');
      expect(response.body?.grantedScopes).toEqual(['users:read']);
      expect(response.body?.effectiveScopes).toEqual([]);
    });
  });

  describe('lifecycle', () => {
    beforeAll(async () => {
      await grantOwnerPermissions([
        { action: 'read', subject: 'User' },
        { action: 'read', subject: 'ApiToken' },
        { action: 'create', subject: 'ApiToken' },
        { action: 'delete', subject: 'ApiToken' },
      ]);
    });

    it('stops accepting a token the moment it is revoked', async () => {
      const created = await mintToken({
        name: 'to-revoke',
        scopes: ['users:read'],
      });
      expect((await call(`/api/v1/users/${user.id}`, { token: created.token })).status).toBe(200);

      const revoked = await call(`/api/v1/tokens/${created.id}`, {
        method: 'DELETE',
        token: user.sessionToken,
      });
      expect(revoked.status).toBe(204);

      const after = await call(`/api/v1/users/${user.id}`, {
        token: created.token,
      });
      expect(after.status).toBe(401);
      expect(after.body?.code).toBe('TOKEN_003');
    });

    it('keeps the revoked record for the audit trail', async () => {
      const created = await mintToken({
        name: 'audit',
        scopes: ['users:read'],
      });
      await call(`/api/v1/tokens/${created.id}`, {
        method: 'DELETE',
        token: user.sessionToken,
      });

      const rows: { revokedAt: Date | null }[] = await dataSource.query(
        'SELECT "revokedAt" FROM "api_token" WHERE id = $1',
        [created.id],
      );
      expect(rows).toHaveLength(1);
      expect(rows[0].revokedAt).not.toBeNull();
    });

    it('records the revocation on the transactional outbox and delivers it', async () => {
      const created = await mintToken({
        name: 'outboxed',
        scopes: ['users:read'],
      });
      await call(`/api/v1/tokens/${created.id}`, {
        method: 'DELETE',
        token: user.sessionToken,
      });

      // The event row was written in the same transaction as the revocation
      // and is drained by the relay right after it, without the request
      // waiting for it: processed, with a lease trail and a human-readable reason.
      await vi.waitFor(async () => {
        const rows: {
          status: string;
          reason: string;
          attempts: number;
          lockedBy: string | null;
          processedAt: Date | null;
        }[] = await dataSource.query(
          `SELECT "status", "reason", "attempts", "lockedBy", "processedAt"
           FROM "outbox_message"
           WHERE "eventName" = 'ApiTokenRevokedDomainEvent' AND "aggregateId" = $1`,
          [created.id],
        );
        expect(rows).toHaveLength(1);
        expect(rows[0].status).toBe('processed');
        expect(rows[0].reason).toContain('revoked');
        expect(rows[0].attempts).toBeGreaterThanOrEqual(1);
        expect(rows[0].processedAt).not.toBeNull();
      });
    });

    it('refuses an expired token', async () => {
      const created = await mintToken({
        name: 'short-lived',
        scopes: ['users:read'],
        expiresInDays: 1,
      });

      await dataSource.query(`UPDATE "api_token" SET "expiresAt" = now() - interval '1 day'`, []);

      const response = await call(`/api/v1/users/${user.id}`, {
        token: created.token,
      });
      expect(response.status).toBe(401);

      await dataSource.query(`UPDATE "api_token" SET "expiresAt" = NULL WHERE id = $1`, [
        created.id,
      ]);
    });

    it('records when a token was last used', async () => {
      const created = await mintToken({
        name: 'usage',
        scopes: ['users:read'],
      });
      await call(`/api/v1/users/${user.id}`, { token: created.token });

      // The usage stamp is written outside the request path; give it a moment.
      await new Promise((resolve) => setTimeout(resolve, 250));

      const rows: { lastUsedAt: Date | null }[] = await dataSource.query(
        'SELECT "lastUsedAt" FROM "api_token" WHERE id = $1',
        [created.id],
      );
      expect(rows[0].lastUsedAt).not.toBeNull();
    });

    it('stamps a busy token once a minute, and never as an edit', async () => {
      // Regression: every request wrote `lastUsedAt` and, through the
      // `@UpdateDateColumn`, `updatedAt` — ten row versions a second for a
      // token polled ten times a second.
      const created = await mintToken({ name: 'busy', scopes: ['users:read'] });
      const read = async () =>
        (
          await dataSource.query(
            'SELECT "lastUsedAt", "updatedAt" FROM "api_token" WHERE id = $1',
            [created.id],
          )
        )[0] as { lastUsedAt: Date | null; updatedAt: Date };
      const minted = await read();

      await call(`/api/v1/users/${user.id}`, { token: created.token });
      await new Promise((resolve) => setTimeout(resolve, 250));
      const first = await read();

      for (let i = 0; i < 20; i++) await call(`/api/v1/users/${user.id}`, { token: created.token });
      await new Promise((resolve) => setTimeout(resolve, 250));
      const after = await read();

      expect(first.lastUsedAt).not.toBeNull();
      expect(after.lastUsedAt).toEqual(first.lastUsedAt);
      expect(after.updatedAt).toEqual(minted.updatedAt);
    });

    it('lets concurrent stamps inside the granularity write once', async () => {
      const created = await mintToken({ name: 'raced', scopes: ['users:read'] });
      const { API_TOKEN_REPOSITORY } = await import('../api-tokens.di-tokens');
      const repository = app.get<{ touchLastUsedAt(id: string, at: Date): Promise<void> }>(
        API_TOKEN_REPOSITORY,
      );
      const at = new Date();
      const secondsLater = (count: number) =>
        Time.fromDate(at).add(Duration.seconds(count)).toDate();

      await repository.touchLastUsedAt(created.id, at);
      await repository.touchLastUsedAt(created.id, secondsLater(30));
      const [row] = await dataSource.query('SELECT "lastUsedAt" FROM "api_token" WHERE id = $1', [
        created.id,
      ]);
      expect(new Date(row.lastUsedAt).getTime()).toBe(at.getTime());

      await repository.touchLastUsedAt(created.id, secondsLater(61));
      const [later] = await dataSource.query('SELECT "lastUsedAt" FROM "api_token" WHERE id = $1', [
        created.id,
      ]);
      expect(new Date(later.lastUsedAt)).toEqual(secondsLater(61));
    });

    it('refuses a token used from outside its IP allowlist', async () => {
      const created = await mintToken({
        name: 'ip-locked',
        scopes: ['users:read'],
        ipAllowlist: ['198.51.100.0/24'],
      });

      const response = await call(`/api/v1/users/${user.id}`, {
        token: created.token,
      });
      expect(response.status).toBe(403);
      expect(response.body?.code).toBe('TOKEN_004');
    });

    it('accepts a token whose allowlist covers the caller', async () => {
      const created = await mintToken({
        name: 'ip-allowed',
        scopes: ['users:read'],
        // Loopback in both families — the test client connects over either.
        ipAllowlist: ['127.0.0.0/8', '::1'],
      });

      const response = await call(`/api/v1/users/${user.id}`, {
        token: created.token,
      });
      expect(response.status).toBe(200);
    });

    it('lists every usable token but only the latest revoked ones, however many pile up', async () => {
      // Regression: the list read every token the owner ever revoked.
      const kept = await mintToken({ name: 'kept', scopes: ['users:read'] });
      const spent = await mintToken({ name: 'spent', scopes: ['users:read'] });
      await call(`/api/v1/tokens/${spent.id}`, { method: 'DELETE', token: user.sessionToken });
      // Sixty more revoked tokens, all newer than the one still in use.
      await dataSource.query(
        `INSERT INTO "api_token"
         SELECT (jsonb_populate_record(NULL::"api_token", to_jsonb(t) || jsonb_build_object(
           'id', gen_random_uuid(),
           'tokenHash', md5(random()::text) || md5(random()::text),
           'createdAt', t."createdAt" + make_interval(secs => g)))).*
           FROM "api_token" t, generate_series(1, 60) g WHERE t.id = $1`,
        [spent.id],
      );

      const listed = await call('/api/v1/tokens', { token: user.sessionToken });

      expect(listed.status).toBe(200);
      const tokens = z
        .array(z.object({ id: z.string(), revokedAt: z.string().nullable() }))
        .parse(listed.body);
      expect(tokens.map((token) => token.id)).toContain(kept.id);
      expect(tokens.filter((token) => token.revokedAt !== null).length).toBeLessThanOrEqual(50);
    });
  });

  // What `GET /v1/tokens` answers until it is paged, pinned so the change
  // that pages it shows what it changed: a bare array, every usable token (the
  // mint cap bounds those), then the newest 50 spent ones cut by
  // `(createdAt, id)` descending, the older ones unreachable.
  describe('the token list, before it is paged', () => {
    it('answers a bare array: every usable token, and the spent ones cut at 50 newest first, ties by id', async () => {
      const owner = await signUp('list-contract@example.com');
      const mint = async (name: string) => {
        const created = await call('/api/v1/tokens', {
          method: 'POST',
          token: owner.sessionToken,
          body: { name, scopes: ['tokens:read'] },
        });
        expect(created.status).toBe(201);
        return (created.body as { id: string }).id;
      };
      const usable = await mint('older than every spent one');
      const oldestSpent = await mint('spent before the cut');
      await call(`/api/v1/tokens/${oldestSpent}`, {
        method: 'DELETE',
        token: owner.sessionToken,
      });
      // Fifty-one more spent tokens, all minted in the same instant.
      await dataSource.query(
        `INSERT INTO "api_token"
         SELECT (jsonb_populate_record(NULL::"api_token", to_jsonb(t) || jsonb_build_object(
           'id', gen_random_uuid(),
           'tokenHash', md5(random()::text) || md5(random()::text)))).*
           FROM "api_token" t, generate_series(1, 51) WHERE t.id = $1`,
        [oldestSpent],
      );
      await dataSource.query(
        `UPDATE "api_token" SET "createdAt" = '2026-01-01T00:00:00Z'
          WHERE "userId" = $1 AND "revokedAt" IS NOT NULL AND id <> $2`,
        [owner.id, oldestSpent],
      );
      await dataSource.query(
        `UPDATE "api_token" SET "createdAt" = '2025-01-01T00:00:00Z' WHERE id = $1`,
        [oldestSpent],
      );
      await dataSource.query(
        `UPDATE "api_token" SET "createdAt" = '2020-01-01T00:00:00Z' WHERE id = $1`,
        [usable],
      );
      const tied: { id: string }[] = await dataSource.query(
        `SELECT id FROM "api_token"
          WHERE "userId" = $1 AND "createdAt" = '2026-01-01T00:00:00Z' ORDER BY id DESC`,
        [owner.id],
      );

      const listed = await call('/api/v1/tokens', { token: owner.sessionToken });

      expect(listed.status).toBe(200);
      expect(Array.isArray(listed.body)).toBe(true);
      const ids = z
        .array(z.object({ id: z.string() }))
        .parse(listed.body)
        .map((token) => token.id);
      expect(ids).toEqual([...tied.slice(0, 50).map((row) => row.id), usable]);
      expect(ids).not.toContain(tied[50].id);
      expect(ids).not.toContain(oldestSpent);
    });
  });

  describe('owner standing', () => {
    /** A fresh account, so its ban or deactivation touches no other test. */
    let owner: { id: UserId; email: string; sessionToken: string };
    let token: string;

    beforeAll(async () => {
      owner = await signUp('standing@example.com');
      const created = await call('/api/v1/tokens', {
        method: 'POST',
        token: owner.sessionToken,
        body: { name: 'standing', scopes: ['tokens:read'] },
      });
      expect(created.status).toBe(201);
      token = (created.body as { token: string }).token;
    });

    // Written straight to the table, so do what the application's own writers
    // do: bring Better Auth's cached copy of the owner's sessions along.
    const setStanding = async (sql: string) => {
      await dataSource.query(`UPDATE "user" SET ${sql} WHERE "id" = $1`, [owner.id]);
      await app.get<SessionCachePort>(SESSION_CACHE).refreshUser(owner.id);
    };

    it('accepts the token of an owner in good standing', async () => {
      expect((await call('/api/v1/me/credential', { token })).status).toBe(200);
    });

    it('refuses the token of an owner banned with no expiry', async () => {
      await setStanding(`"banned" = true, "banExpires" = NULL`);

      const response = await call('/api/v1/me/credential', { token });
      expect(response.status).toBe(401);
      expect(response.body?.code).toBe('TOKEN_003');
    });

    it('refuses the token while the ban has not expired', async () => {
      await setStanding(`"banned" = true, "banExpires" = now() + interval '1 hour'`);

      const response = await call('/api/v1/me/credential', { token });
      expect(response.status).toBe(401);
      expect(response.body?.code).toBe('TOKEN_003');
    });

    it('refuses a banned owner’s session with the same answer as no session', async () => {
      // A ban written straight to the table leaves the session rows alive (the
      // plugin's own ban deletes them); the rule still refuses them.
      await setStanding(`"banned" = true, "banExpires" = NULL`);

      const banned = await call('/api/v1/users/me', { token: owner.sessionToken });
      const anonymous = await call('/api/v1/users/me');
      expect(banned.status).toBe(401);
      expect(banned.body?.code).toBe('AUTH_001');
      expect(banned.body?.detail).toBe(anonymous.body?.detail);
    });

    it('accepts the token again once the ban has expired', async () => {
      await setStanding(`"banned" = true, "banExpires" = now() - interval '1 minute'`);

      expect((await call('/api/v1/me/credential', { token })).status).toBe(200);
      expect((await call('/api/v1/users/me', { token: owner.sessionToken })).status).toBe(200);
    });

    it('refuses the token and the session of a deactivated owner', async () => {
      await setStanding(`"banned" = false, "banExpires" = NULL, "isActive" = false`);

      const byToken = await call('/api/v1/me/credential', { token });
      expect(byToken.status).toBe(401);
      expect(byToken.body?.code).toBe('TOKEN_003');

      const bySession = await call('/api/v1/users/me', { token: owner.sessionToken });
      expect(bySession.status).toBe(401);
      expect(bySession.body?.code).toBe('AUTH_001');

      await setStanding(`"isActive" = true`);
    });

    it('signs a deactivated account out everywhere, through the outbox', async () => {
      // Only a change from active raises the event.
      await setStanding(`"banned" = false, "banExpires" = NULL, "isActive" = true`);
      const { CommandBus } = await import('@nestjs/cqrs');
      const { UpdateUserCommand } = await import(
        '../../users/commands/update-user/update-user.command'
      );
      const countSessions = async () =>
        Number(
          (
            await dataSource.query('SELECT count(*)::int AS n FROM "session" WHERE "userId" = $1', [
              owner.id,
            ])
          )[0].n,
        );
      expect(await countSessions()).toBeGreaterThan(0);

      await app
        .get(CommandBus)
        .execute(new UpdateUserCommand({ userId: owner.id, isActive: false }));

      // The relay is woken on commit, and marks the row once every listener is done.
      await vi.waitFor(async () => {
        const rows: { status: string }[] = await dataSource.query(
          `SELECT "status" FROM "outbox_message"
           WHERE "eventName" = 'UserDeactivatedDomainEvent' AND "aggregateId" = $1`,
          [owner.id],
        );
        expect(rows).toEqual([{ status: 'processed' }]);
      }, DELIVERY_TIMEOUT_MS);
      expect(await countSessions()).toBe(0);
    });
  });

  describe('organization restriction', () => {
    it('refuses a token acting on an organization it is not scoped to', async () => {
      await grantOwnerPermissions([
        { action: 'read', subject: 'Member' },
        { action: 'read', subject: 'ApiToken' },
        { action: 'create', subject: 'ApiToken' },
      ]);

      // A membership of an organization with a known id, to scope the token to
      // (the personal workspace sign-up provisions has an id the test does not
      // know).
      const organizationId = '44444444-4444-4444-8444-444444444444';
      await dataSource.query(
        `INSERT INTO "organization" ("id", "name", "slug", "createdAt")
           VALUES ($1, 'Integration Org', 'integration-org', now())
           ON CONFLICT ("id") DO NOTHING`,
        [organizationId],
      );
      await dataSource.query(
        `INSERT INTO "member" ("id", "organizationId", "userId", "role", "createdAt")
           VALUES ($1, $2, $3, 'owner', now())`,
        ['55555555-5555-4555-8555-555555555555', organizationId, user.id],
      );

      const { token } = await mintToken({
        name: 'org-scoped',
        scopes: ['members:read'],
        organizationIds: [organizationId],
      });

      const foreign = '22222222-2222-4222-8222-222222222222';
      const response = await call(`/api/v1/organizations/${foreign}/members`, {
        token,
      });

      expect(response.status).toBe(403);
      expect(response.body?.code).toBe('TOKEN_007');
    });

    /**
     * Removing a member (or leaving) ends in `MembershipAccessPolicy.revoke`,
     * which stages the ended membership on the outbox; this module revokes the
     * tokens pinned to that organization. Until it is delivered the resolver
     * refuses them anyway; once it is, adding the person back does not bring
     * the old tokens back. A token that follows its owner's memberships is
     * untouched.
     */
    it('revokes a removed member’s tokens pinned to the organization, and refuses them meanwhile', async () => {
      await grantOwnerPermissions([
        { action: 'read', subject: 'Member' },
        { action: 'read', subject: 'ApiToken' },
        { action: 'create', subject: 'ApiToken' },
      ]);
      const organizationId = testId<OrganizationId>('66666666-6666-4666-8666-666666666666');
      const memberId = '77777777-7777-4777-8777-777777777777';
      await dataSource.query(
        `INSERT INTO "organization" ("id", "name", "slug", "createdAt")
           VALUES ($1, 'Left Org', 'left-org', now())`,
        [organizationId],
      );
      const addMember = () =>
        dataSource.query(
          `INSERT INTO "member" ("id", "organizationId", "userId", "role", "createdAt")
             VALUES ($1, $2, $3, 'member', now())`,
          [memberId, organizationId, user.id],
        );
      await addMember();

      const pinned = await mintToken({
        name: 'pinned-to-left',
        scopes: ['members:read'],
        organizationIds: [organizationId],
      });
      const following = await mintToken({ name: 'follows-owner', scopes: ['members:read'] });
      expect((await call('/api/v1/me/credential', { token: pinned.token })).status).toBe(200);

      // Better Auth's delete, then what the façade's remove-member does after it.
      await dataSource.query('DELETE FROM "member" WHERE "id" = $1', [memberId]);
      const { MembershipAccessPolicy } = await import(
        '../../organizations/application/membership-access.policy'
      );
      await app.get(MembershipAccessPolicy).revoke(user.id, organizationId);

      const meanwhile = await call('/api/v1/me/credential', { token: pinned.token });
      expect(meanwhile.status).toBe(401);
      expect(meanwhile.body?.code).toBe('TOKEN_003');

      await vi.waitFor(async () => {
        const rows: { id: string; revokedAt: Date | null }[] = await dataSource.query(
          'SELECT "id", "revokedAt" FROM "api_token" WHERE "id" = ANY($1)',
          [[pinned.id, following.id]],
        );
        const revokedAt = new Map(rows.map((row) => [row.id, row.revokedAt]));
        expect(revokedAt.get(pinned.id)).not.toBeNull();
        expect(revokedAt.get(following.id)).toBeNull();
      });

      await addMember();
      const readded = await call('/api/v1/me/credential', { token: pinned.token });
      expect(readded.status).toBe(401);
      expect((await call('/api/v1/me/credential', { token: following.token })).status).toBe(200);
    });

    // What breaks this: a pinned token the write leaves out, two deliveries of
    // one ended membership each raising its events, or a token revoked with no
    // event when staging them fails.
    it('revokes every pinned token once between two deliveries at once, or none when the write fails', async () => {
      const owner = await signUp('many-pins@example.com');
      const organizationId = newId<OrganizationId>();
      const names = ['pin-a', 'pin-b', 'pin-c'];
      const rows: { id: string }[] = await dataSource.query(
        `INSERT INTO "api_token" ("id", "userId", "name", "prefix", "tokenHash", "scopes", "organizationIds")
         SELECT gen_random_uuid(), $1, n, 'pfx_' || n, md5(random()::text), '["members:read"]'::jsonb, $3::jsonb
           FROM unnest($2::text[]) AS n RETURNING "id"`,
        [owner.id, names, JSON.stringify([organizationId])],
      );
      const ids = rows.map((row) => row.id).sort();
      const { API_TOKEN_REPOSITORY } = await import('../api-tokens.di-tokens');
      const tokens: ApiTokenRepositoryPort = app.get(API_TOKEN_REPOSITORY);
      const revoke = () => tokens.revokePinnedTo(owner.id, organizationId, new Date());
      const live = async () => {
        const left: { id: string }[] = await dataSource.query(
          `SELECT "id" FROM "api_token" WHERE "id" = ANY($1) AND "revokedAt" IS NULL`,
          [ids],
        );
        return left.length;
      };

      await dataSource.query(
        `ALTER TABLE "outbox_message" ADD CONSTRAINT "refuse_for_test"
           CHECK ("aggregateId" IS DISTINCT FROM '${ids[1]}') NOT VALID`,
      );
      try {
        await expect(revoke()).rejects.toThrow(/refuse_for_test/);
      } finally {
        await dataSource.query(`ALTER TABLE "outbox_message" DROP CONSTRAINT "refuse_for_test"`);
      }
      expect(await live()).toBe(3);

      const answers = await Promise.all([revoke(), revoke()]);
      expect(answers.map((answer) => answer.length).sort()).toEqual([0, 3]);
      expect(answers.flat().sort()).toEqual(ids);
      expect(await live()).toBe(0);
    });

    it('refuses to scope a token to an organization the creator does not belong to', async () => {
      const response = await call('/api/v1/tokens', {
        method: 'POST',
        token: user.sessionToken,
        body: {
          name: 'foreign-org',
          scopes: ['members:read'],
          organizationIds: ['33333333-3333-4333-8333-333333333333'],
        },
      });

      expect(response.status).toBe(403);
      expect(response.body?.code).toBe('TOKEN_008');
    });
  });

  describe('OAuth provider for MCP clients', () => {
    it('publishes authorization-server metadata', async () => {
      const response = await fetch(`${baseUrl}/api/auth/.well-known/oauth-authorization-server`);
      expect(response.status).toBe(200);

      const metadata = (await response.json()) as {
        authorization_endpoint?: string;
        token_endpoint?: string;
        registration_endpoint?: string;
        scopes_supported?: string[];
        code_challenge_methods_supported?: string[];
      };

      expect(metadata.authorization_endpoint).toBeTruthy();
      expect(metadata.token_endpoint).toBeTruthy();
      // Dynamic client registration is what lets an MCP client connect without
      // being pre-provisioned.
      expect(metadata.registration_endpoint).toBeTruthy();
      expect(metadata.code_challenge_methods_supported).toContain('S256');
      // The deployment's own catalog, not just the OIDC standard scopes.
      expect(metadata.scopes_supported).toEqual(
        expect.arrayContaining(['openid', 'users:read', 'roles:write']),
      );
    });
  });

  // Pre-account squatting: someone registers the victim's address first and
  // issues a credential that would outlive the real owner's password reset.
  describe('an account whose email is not verified', () => {
    let squatter: { id: string; email: string; sessionToken: string };

    beforeAll(async () => {
      squatter = await signUp('squatter@example.com', { verified: false });
    });

    it('is refused a token with TOKEN_010, and nothing is inserted', async () => {
      const refused = await call('/api/v1/tokens', {
        method: 'POST',
        token: squatter.sessionToken,
        body: { name: 'squatted', scopes: ['tokens:read'] },
      });

      expect(refused.status).toBe(403);
      expect(refused.body?.code).toBe('TOKEN_010');
      const rows: { n: number }[] = await dataSource.query(
        'SELECT count(*)::int AS n FROM "api_token" WHERE "userId" = $1',
        [squatter.id],
      );
      expect(rows[0].n).toBe(0);
    });
  });

  describe('a password reset', () => {
    // The revocation of API tokens arrives through the outbox, seconds after
    // the reset. Regression: in that window a token holding `tokens:write`
    // kept working, and the token it minted outlived the reset.
    describe('before its revocation is delivered', () => {
      let handle: ReturnType<typeof vi.spyOn>;

      beforeEach(async () => {
        const { PasswordResetDomainEventHandler } = await import(
          '../application/event-handlers/password-reset.domain-event-handler'
        );
        handle = vi
          .spyOn(app.get(PasswordResetDomainEventHandler), 'handle')
          .mockResolvedValue(undefined);
      });

      afterEach(() => handle.mockRestore());

      it('refuses a token minted before it, and every token that token mints', async () => {
        const owner = await signUp('raced@example.com');
        const minted = await call('/api/v1/tokens', {
          method: 'POST',
          token: owner.sessionToken,
          body: { name: 'minter', scopes: ['tokens:write'] },
        });
        expect(minted.status).toBe(201);
        const minter = (minted.body as { token: string }).token;
        const [{ issuedAt }]: { issuedAt: Date }[] = await dataSource.query(
          'SELECT "issuedAt" FROM "api_token" WHERE "userId" = $1',
          [owner.id],
        );

        await resetPassword(owner);

        expect((await call('/api/v1/me/credential', { token: minter })).status).toBe(401);
        const remint = await call('/api/v1/tokens', {
          method: 'POST',
          token: minter,
          body: { name: 'after the reset', scopes: ['tokens:read'] },
        });
        expect(remint.status).toBe(401);

        // A mint whose request resolved the minter before the reset and lands
        // after it: the handler runs with the minter's issue time.
        const { CommandBus } = await import('@nestjs/cqrs');
        const { CreateApiTokenCommand } = await import(
          '../commands/create-api-token/create-api-token.command'
        );
        const raced = await app
          .get(CommandBus)
          .execute<InstanceType<typeof CreateApiTokenCommand>, { secret: string }>(
            new CreateApiTokenCommand({
              actor: {
                id: owner.id,
                role: 'user',
                credential: { scopes: ['tokens:write'], organizationIds: null },
                issuedUnder: issuedAt,
              },
              name: 'raced the reset',
              scopes: ['tokens:read'],
            }),
          );
        const refused = await call('/api/v1/me/credential', { token: raced.secret });
        expect(refused.status).toBe(401);
        expect(refused.body?.code).toBe('TOKEN_003');

        // Nothing marked them revoked, though the reset was delivered: the cutoff
        // alone refused them.
        await vi.waitFor(() => expect(handle).toHaveBeenCalled(), DELIVERY_TIMEOUT_MS);
        const tokens: { revokedAt: Date | null }[] = await dataSource.query(
          'SELECT "revokedAt" FROM "api_token" WHERE "userId" = $1',
          [owner.id],
        );
        expect(tokens.map((token) => token.revokedAt)).toEqual([null, null]);
      });

      it('keeps a token minted after it, from a session signed in after it', async () => {
        const owner = await signUp('fresh-start@example.com');
        await resetPassword(owner);
        const signedIn = await fetch(`${baseUrl}/api/auth/sign-in/email`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ email: owner.email, password: 'Integration-test-password-2' }),
        });
        expect(signedIn.ok).toBe(true);
        const sessionToken = signedIn.headers.get('set-auth-token') as string;
        expect(sessionToken).toBeTruthy();

        const minted = await call('/api/v1/tokens', {
          method: 'POST',
          token: sessionToken,
          body: { name: 'after the reset', scopes: ['tokens:read'] },
        });
        expect(minted.status).toBe(201);
        const pat = (minted.body as { token: string }).token;
        expect((await call('/api/v1/me/credential', { token: pat })).status).toBe(200);
      });
    });
  });
});
