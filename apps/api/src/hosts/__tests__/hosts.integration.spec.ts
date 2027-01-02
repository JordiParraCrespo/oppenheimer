import { createHash, generateKeyPairSync, type KeyObject, randomUUID, sign } from 'node:crypto';
import { getQueueToken } from '@nestjs/bullmq';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { CapabilitiesService, Duration, Time } from '@oppenheimer/backend-core';
import { newId } from '@oppenheimer/backend-ddd';
import { EmailService } from '@oppenheimer/backend-email';
import {
  type HostFactsDto,
  type HostId,
  hostIdSchema,
  QUEUE_NAMES,
  type UserId,
} from '@oppenheimer/shared';
import type { Queue } from 'bullmq';
import { DataSource } from 'typeorm';
import { PostgresQueryRunner } from 'typeorm/driver/postgres/PostgresQueryRunner';
import { z } from 'zod';
import { testId } from '../../__tests__/ids.spec-support';
import { useTestDatabase, useTestRedis } from '../../__tests__/integration-services';
import { emailServiceFake } from '../../__tests__/platform-fakes.spec-support';
import { sessionsWaitingForALock } from '../../__tests__/uncommitted-write.spec-support';
import type { SessionCachePort } from '../../auth/application/session-cache.port';
import { SESSION_CACHE } from '../../auth/auth.di-tokens';
import type { HostClaudeAccountsPort } from '../application/claude-accounts/host-claude-accounts.port';
import type { HostPresencePort } from '../application/presence/host-presence.port';
import type { HostRepositoryPort } from '../database/host.repository.port';
import { HostMetadataRepository } from '../database/host-metadata.repository';
import type { HostMetadataRepositoryPort } from '../database/host-metadata.repository.port';
import type { HostPairingTokenRepositoryPort } from '../database/host-pairing-token.repository.port';
import {
  HOST_CLAUDE_ACCOUNTS,
  HOST_METADATA_REPOSITORY,
  HOST_PAIRING_TOKEN_REPOSITORY,
  HOST_PRESENCE,
  HOST_REPOSITORY,
} from '../hosts.di-tokens';

/** A listing's body, as far as these tests read it. */
const rowsWithId = z.array(z.object({ id: z.string() }));

/**
 * Pairing, against a real Postgres and Redis, for two properties only the database
 * has:
 *
 *  - **redemption is single-use under concurrency**: two requests presenting one
 *    secret at once produce one host and one refusal. The rule is a single
 *    `UPDATE … WHERE … RETURNING`, so only two real connections racing tests it.
 *  - **the default role grants `manage Host`**: a live database's roles are rows the
 *    migrations wrote, not the fallback constant, and a missing rule is a 403 on
 *    every host route that a stubbed ability would never notice.
 *  - **a write on a stale copy of a host is refused**: two copies loaded before
 *    either is saved, saved one after the other, and the second must not put back
 *    what the first changed — the property `writeVersioned` exists for.
 *
 * The schema is built by the migrations, not `synchronize`, so a bad migration fails
 * here.
 */
describe('Hosts & pairing (integration)', () => {
  let app: INestApplication;
  let baseUrl: string;
  let dataSource: DataSource;
  let hosts: HostRepositoryPort;

  /** Signed-in owner of the hosts under test. */
  let user: { id: UserId; email: string; sessionToken: string };

  /** The control plane's own key, so `fingerprint` in a response is checkable. */
  const controlPlane = generateKeyPairSync('ed25519');

  beforeAll(async () => {
    await useTestDatabase();
    await useTestRedis();

    process.env.BETTER_AUTH_SECRET = 'integration-test-secret-value-32-chars';

    // The address gate (`TOKEN_010`) holds only where the deployment delivers
    // email, so this suite runs on one that does. The transport is never
    // reached: `EmailService` is replaced below.
    process.env.EMAIL_PROVIDER = 'nodemailer';
    process.env.SMTP_HOST = '127.0.0.1';

    // Without the key, the release base and the installer, minting and
    // registering answer HOSTS_004 and no machine can pair.
    process.env.CONTROL_PLANE_SIGNING_KEY = controlPlane.privateKey
      .export({ format: 'der', type: 'pkcs8' })
      .toString('base64');
    process.env.RUNNER_RELEASE_BASE_URL = 'https://releases.example.test';
    process.env.RUNNER_INSTALL_URL = 'https://releases.example.test/install.sh';
    process.env.RUNNER_RELEASE_CHANNEL = 'stable';

    const { AppModule } = await import('../../app.module');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(EmailService)
      .useValue(deliveredNowhere())
      .compile();

    app = moduleRef.createNestApplication({ bodyParser: false });

    // Mirror `main.ts`: the global prefix, URI versioning and the pipes are part
    // of the pipeline these tests exercise.
    const { VersioningType } = await import('@nestjs/common');
    const { SanitizePipe } = await import('@oppenheimer/backend-core');
    const { ZodValidationPipe } = await import('nestjs-zod');

    app.setGlobalPrefix('api');
    app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
    app.useGlobalPipes(new SanitizePipe(), new ZodValidationPipe());

    await app.listen(0);
    baseUrl = (await app.getUrl()).replace('[::1]', '127.0.0.1');
    dataSource = moduleRef.get(DataSource);
    hosts = moduleRef.get<HostRepositoryPort>(HOST_REPOSITORY);

    user = await signUp('host-owner@example.com');
  }, 180000);

  afterAll(async () => {
    await app?.close();
  });

  interface CallOptions {
    method?: string;
    token?: string;
    body?: unknown;
    headers?: Record<string, string>;
  }

  async function call(path: string, options: CallOptions = {}) {
    const response = await fetch(`${baseUrl}${path}`, {
      method: options.method ?? 'GET',
      headers: {
        accept: 'application/json',
        ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
        ...(options.body === undefined ? {} : { 'content-type': 'application/json' }),
        ...options.headers,
      },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });

    const text = await response.text();
    return {
      status: response.status,
      body: text ? (JSON.parse(text) as Record<string, unknown>) : undefined,
    };
  }

  /**
   * Register a user through Better Auth and return a bearer session token. The
   * address is marked verified unless asked otherwise, as following the
   * verification email would: pairing a host needs it (`TOKEN_010`).
   */
  async function signUp(email: string, { verified = true }: { verified?: boolean } = {}) {
    const response = await fetch(`${baseUrl}/api/auth/sign-up/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email,
        password: 'Integration-test-password-1',
        name: 'Host Owner',
        firstName: 'Host',
        lastName: 'Owner',
      }),
    });

    expect(response.ok).toBe(true);
    const sessionToken = response.headers.get('set-auth-token');
    expect(sessionToken).toBeTruthy();

    const payload = (await response.json()) as { user: { id: UserId; email: string } };
    if (verified) {
      await dataSource.query('UPDATE "user" SET "emailVerified" = true WHERE "id" = $1', [
        payload.user.id,
      ]);
      await app.get<SessionCachePort>(SESSION_CACHE).refreshUser(payload.user.id);
    }
    return {
      id: payload.user.id,
      email: payload.user.email,
      sessionToken: sessionToken as string,
    };
  }

  /** Mint a pairing token and pull its secret out of the install command. */
  async function mintPairingToken(name = 'Dev box') {
    const created = await call('/api/v1/hosts/pairing', {
      method: 'POST',
      token: user.sessionToken,
      body: { name },
    });

    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const installCommand = created.body?.installCommand as string;
    const secret = /OPPENHEIMER_REGISTRATION_TOKEN=(\S+)/.exec(installCommand)?.[1] as string;
    expect(secret).toMatch(/^opr_reg_/);

    return { id: created.body?.id as string, secret, body: created.body };
  }

  /** A machine's keypair, encoded the way the runner encodes it. */
  function hostKey() {
    const { publicKey, privateKey } = generateKeyPairSync('ed25519');
    const raw = publicKey.export({ format: 'der', type: 'spki' }).subarray(12);
    return {
      privateKey,
      base64: raw.toString('base64'),
      fingerprint: createHash('sha256').update(raw).digest('hex'),
    };
  }

  /**
   * The document `apps/runner/internal/host/domain.Facts` marshals — the shared
   * schema takes that struct verbatim, so this is the payload a real
   * `runner register` sends, not an API-shaped approximation of it.
   */
  const FACTS: HostFactsDto = {
    platform: 'macos',
    osVersion: '15.2',
    arch: 'arm64',
    hostname: 'devbox.local',
    user: 'jordi',
    home: '/Users/jordi',
    root: false,
    tools: [
      { name: 'git', path: '/usr/bin/git', version: '2.51.0', required: true },
      { name: 'tmux', path: '/opt/homebrew/bin/tmux', version: '3.5a', required: true },
      { name: 'claude', required: false },
    ],
    workspacePath: '/Users/jordi/oppenheimer-ai',
    diskFreeBytes: 214_748_364_800,
    runnerVersion: '0.3.1',
  };

  function register(secret: string, key: ReturnType<typeof hostKey>, name = 'detected-name') {
    return call('/api/v1/hosts/register', {
      method: 'POST',
      body: { token: secret, name, publicKey: key.base64, facts: FACTS },
    });
  }

  /** The boot assertion the runner signs on every dial. */
  function bootAssertion(privateKey: KeyObject, hostId: HostId, jti = randomJti()) {
    const now = Math.floor(Date.now() / 1000);
    const header = Buffer.from(JSON.stringify({ alg: 'EdDSA', typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(
      JSON.stringify({
        iss: hostId,
        sub: hostId,
        // With no `CONTROL_PLANE_URL` set, the control plane URL is `BETTER_AUTH_URL`.
        aud: process.env.BETTER_AUTH_URL ?? 'http://localhost:3001',
        jti,
        iat: now,
        exp: now + 300,
      }),
    ).toString('base64url');
    const signature = sign(null, Buffer.from(`${header}.${payload}`), privateKey);
    return `${header}.${payload}.${signature.toString('base64url')}`;
  }

  function randomJti(): string {
    return randomUUID().replace(/-/g, '');
  }

  describe('migration', () => {
    it('creates the host table with no organization column', async () => {
      const columns: { column_name: string; data_type: string; is_nullable: string }[] =
        await dataSource.query(
          `SELECT column_name, data_type, is_nullable
             FROM information_schema.columns WHERE table_name = 'host'`,
        );
      const byName = new Map(columns.map((column) => [column.column_name, column]));

      // The absence is the assertion: a host belongs to a person, and a tenant
      // column here would make the same laptop invisible from a second workspace.
      expect(byName.has('organizationId')).toBe(false);
      expect(byName.get('ownerUserId')?.is_nullable).toBe('NO');
      expect(byName.get('capabilities')?.data_type).toBe('jsonb');
      expect(byName.get('publicKey')?.data_type).toBe('text');
      expect(byName.get('unpairedAt')?.is_nullable).toBe('YES');

      // No rotation columns yet: nothing in this slice can write a retired key,
      // and three nullable fields with no writer are harder to explain than
      // adding them when the link can carry a rotation.
      expect(byName.has('previousPublicKey')).toBe(false);
      expect(byName.has('previousPublicKeyFingerprint')).toBe(false);
      expect(byName.has('previousPublicKeyExpiresAt')).toBe(false);
    });

    it('names the token’s owner column the same as the host’s', async () => {
      const columns: { column_name: string }[] = await dataSource.query(
        `SELECT column_name FROM information_schema.columns
          WHERE table_name = 'host_pairing_token'`,
      );
      const names = columns.map((column) => column.column_name);

      expect(names).toContain('ownerUserId');
      expect(names).not.toContain('createdByUserId');
    });

    it('stores both pairing source addresses as inet', async () => {
      const columns: { column_name: string; data_type: string }[] = await dataSource.query(
        `SELECT column_name, data_type
           FROM information_schema.columns WHERE table_name = 'host_pairing_token'`,
      );
      const byName = new Map(columns.map((column) => [column.column_name, column.data_type]));

      expect(byName.get('createdFromIp')).toBe('inet');
      expect(byName.get('redeemedFromIp')).toBe('inet');
    });

    it('makes the token digest unique, so one secret cannot be stored twice', async () => {
      const indexes: { indexdef: string }[] = await dataSource.query(
        `SELECT indexdef FROM pg_indexes WHERE tablename = 'host_pairing_token'`,
      );
      expect(indexes.some((index) => /UNIQUE.*tokenHash/i.test(index.indexdef))).toBe(true);
    });

    it('makes the host key fingerprint unique', async () => {
      const indexes: { indexdef: string }[] = await dataSource.query(
        `SELECT indexdef FROM pg_indexes WHERE tablename = 'host'`,
      );
      expect(indexes.some((index) => /UNIQUE.*publicKeyFingerprint/i.test(index.indexdef))).toBe(
        true,
      );
    });

    it('grants the default user role its own hosts', async () => {
      const [role]: { permissions: { action: string; subject: string; conditions?: unknown }[] }[] =
        await dataSource.query(
          `SELECT permissions FROM "role" WHERE name = 'user' AND "organizationId" IS NULL`,
        );

      const hostRules = role.permissions.filter((rule) => rule.subject === 'Host');
      expect(hostRules).toHaveLength(1);
      expect(hostRules[0].action).toBe('manage');
      // Conditioned on the owner, or every account would manage every machine.
      // biome-ignore lint/suspicious/noTemplateCurlyInString: a condition placeholder the ability factory interpolates, not a template literal
      expect(hostRules[0].conditions).toEqual({ ownerUserId: '${user.id}' });
    });
  });

  describe('minting a pairing token', () => {
    it('returns the secret exactly once, inside the install command', async () => {
      const minted = await mintPairingToken('Laptop');

      expect(minted.body?.installCommand).toContain('https://releases.example.test/install.sh');
      expect(minted.body?.agentPrompt).toContain('Install the Oppenheimer runner');
      expect(minted.body?.prefix).toMatch(/^opr_reg_/);

      const listed = await call('/api/v1/hosts/pairing', { token: user.sessionToken });
      expect(JSON.stringify(listed.body)).not.toContain(minted.secret);
    });

    it('stores only a digest, and the address it was minted from', async () => {
      const minted = await mintPairingToken();

      const rows: { tokenHash: string; createdFromIp: string | null }[] = await dataSource.query(
        'SELECT "tokenHash", "createdFromIp" FROM "host_pairing_token" WHERE "id" = $1',
        [minted.id],
      );
      expect(rows[0].tokenHash).toBe(createHash('sha256').update(minted.secret).digest('hex'));
      expect(rows[0].tokenHash).not.toBe(minted.secret);
      expect(rows[0].createdFromIp).toBeTruthy();
    });

    /** Mint as `owner`, who is a fresh account so no other test's tokens count. */
    const mintAs = (owner: { sessionToken: string }, body: Record<string, unknown>) =>
      call('/api/v1/hosts/pairing', { method: 'POST', token: owner.sessionToken, body });
    const revokedAt = async (id: string) =>
      (
        (await dataSource.query('SELECT "revokedAt" FROM "host_pairing_token" WHERE "id" = $1', [
          id,
        ])) as { revokedAt: Date | null }[]
      )[0].revokedAt;

    it('holds the cap when mints race', async () => {
      const owner = await signUp('cap-race@example.com');

      const results = await Promise.all(
        Array.from({ length: 8 }, () => mintAs(owner, { name: 'Race' })),
      );

      // The count and the insert are one serialised write, so of eight at once
      // only the cap of five find room.
      expect(results.filter((r) => r.status === 201)).toHaveLength(5);
      for (const refused of results.filter((r) => r.status !== 201)) {
        expect(refused.status).toBe(429);
        expect(refused.body?.code).toBe('HOSTS_006');
      }
    });

    it('replaces a token in the same write, even at the cap', async () => {
      const owner = await signUp('cap-replace@example.com');
      const held = [];
      for (let i = 0; i < 5; i++) held.push(await mintAs(owner, { name: 'Full' }));
      expect((await mintAs(owner, { name: 'Full' })).status).toBe(429);

      const replacement = await mintAs(owner, { name: 'Full', replaces: held[0].body?.id });

      expect(replacement.status).toBe(201);
      expect(await revokedAt(held[0].body?.id as string)).not.toBeNull();
    });

    // Pre-account squatting: a paired host survives the real owner's password
    // reset, so an address nobody proved may not pair one.
    it('is refused with TOKEN_010 to an account whose email is not verified', async () => {
      const squatter = await signUp('host-squatter@example.com', { verified: false });

      const refused = await mintAs(squatter, { name: 'Squatted' });

      expect(refused.status).toBe(403);
      expect(refused.body?.code).toBe('TOKEN_010');
      const rows: { n: number }[] = await dataSource.query(
        'SELECT count(*)::int AS n FROM "host_pairing_token" WHERE "ownerUserId" = $1',
        [squatter.id],
      );
      expect(rows[0].n).toBe(0);
    });

    it('leaves the old token alone when the mint is refused', async () => {
      const owner = await signUp('cap-refused@example.com');
      const stranger = await signUp('cap-stranger@example.com');
      const mine = await mintAs(owner, { name: 'Mine' });

      const refused = await mintAs(stranger, { name: 'Theirs', replaces: mine.body?.id });

      expect(refused.status).toBe(404);
      expect(refused.body?.code).toBe('HOSTS_002');
      expect(await revokedAt(mine.body?.id as string)).toBeNull();
    });
  });

  describe('registering a host', () => {
    it('pairs the machine, adopts the token’s name and answers the pinned fingerprint', async () => {
      const minted = await mintPairingToken('Named by the console');
      const key = hostKey();

      const registered = await register(minted.secret, key);

      expect(registered.status, JSON.stringify(registered.body)).toBe(201);
      const expected = createHash('sha256')
        .update(controlPlane.publicKey.export({ format: 'der', type: 'spki' }).subarray(12))
        .digest('hex');
      expect(registered.body?.fingerprint).toBe(expected);
      expect(registered.body?.channel).toBe('stable');

      const host = await call(`/api/v1/hosts/${registered.body?.hostId}`, {
        token: user.sessionToken,
      });
      expect(host.status).toBe(200);
      expect(host.body).toMatchObject({
        name: 'Named by the console',
        ownerUserId: user.id,
        hostname: 'devbox.local',
        os: 'macos 15.2',
        arch: 'arm64',
        runnerVersion: '0.3.1',
        // Nothing has sent a heartbeat, so it cannot be online.
        online: false,
      });
      // `FACTS` is `Facts` as Go marshals it, including a `claude` probe with no
      // path: a schema only the unit fixtures could satisfy fails here.
      expect(host.body?.capabilities).toEqual(FACTS);
      expect(host.body?.publicKeyFingerprint).toBe(key.fingerprint);
    });

    it('queues the security email that tells the owner a machine was paired', async () => {
      // The unit test mocks the queue, and a mock accepts job ids BullMQ
      // refuses: a colon in a custom id made every add throw, so no owner was
      // ever told. Only the real queue can say the job is there.
      const minted = await mintPairingToken('Notify the owner');
      const registered = await register(minted.secret, hostKey());
      expect(registered.status, JSON.stringify(registered.body)).toBe(201);
      const hostId = registered.body?.hostId as string;

      const emails = app.get<Queue>(getQueueToken(QUEUE_NAMES.EMAIL));
      await vi.waitFor(
        async () => {
          const job = await emails.getJob(`host-paired-${hostId}`);
          expect(job?.name).toBe('host-paired');
          expect(job?.data).toMatchObject({
            to: user.email,
            userId: user.id,
            hostId,
            hostName: 'Notify the owner',
          });
        },
        { timeout: 10_000, interval: 200 },
      );
    });

    it('refuses a facts document that is not one', async () => {
      const minted = await mintPairingToken();
      const refused = await call('/api/v1/hosts/register', {
        method: 'POST',
        body: {
          token: minted.secret,
          name: 'wrong shape',
          publicKey: hostKey().base64,
          facts: { hostname: 'devbox.local', os: 'macos', arch: 'arm64' },
        },
      });

      // A validation failure, not a pairing failure: the token is untouched and
      // can still be spent by a runner that sends what it is specified to send.
      expect(refused.status).toBe(400);
    });

    it('records where the token was spent, beside where it was minted', async () => {
      const minted = await mintPairingToken();
      await register(minted.secret, hostKey());

      const rows: { redeemedFromIp: string | null; redeemedHostId: HostId | null }[] =
        await dataSource.query(
          'SELECT "redeemedFromIp", "redeemedHostId" FROM "host_pairing_token" WHERE "id" = $1',
          [minted.id],
        );
      expect(rows[0].redeemedFromIp).toBeTruthy();
      expect(rows[0].redeemedHostId).toBeTruthy();
    });

    it('is single-use under two concurrent redemptions', async () => {
      const minted = await mintPairingToken();
      const first = hostKey();
      const second = hostKey();

      const [a, b] = await Promise.all([
        register(minted.secret, first),
        register(minted.secret, second),
      ]);

      const statuses = [a.status, b.status].sort();
      expect(statuses).toEqual([201, 401]);
      const refused = a.status === 401 ? a : b;
      expect(refused.body?.code).toBe('HOSTS_003');

      const rows: { count: string }[] = await dataSource.query(
        'SELECT count(*) FROM "host" WHERE "publicKeyFingerprint" = ANY($1)',
        [[first.fingerprint, second.fingerprint]],
      );
      expect(Number(rows[0].count)).toBe(1);
    });

    it('returns the same host when the same machine retries', async () => {
      const minted = await mintPairingToken();
      const key = hostKey();

      const first = await register(minted.secret, key);
      const retry = await register(minted.secret, key);

      expect(retry.status).toBe(201);
      expect(retry.body?.hostId).toBe(first.body?.hostId);
    });

    it('refuses a revoked token', async () => {
      const minted = await mintPairingToken();
      const revoked = await call(`/api/v1/hosts/pairing/${minted.id}`, {
        method: 'DELETE',
        token: user.sessionToken,
      });
      expect(revoked.status).toBe(204);

      const registered = await register(minted.secret, hostKey());

      expect(registered.status).toBe(401);
      expect(registered.body?.code).toBe('HOSTS_003');
    });

    it('refuses a token nobody minted', async () => {
      const registered = await register('opr_reg_never-existed-0123456789', hostKey());

      expect(registered.status).toBe(401);
      expect(registered.body?.code).toBe('HOSTS_003');
    });
  });

  describe('the host principal', () => {
    it('unpairs itself with a signed assertion, and says so idempotently', async () => {
      const minted = await mintPairingToken();
      const key = hostKey();
      const registered = await register(minted.secret, key);
      const hostId = hostIdSchema.parse(registered.body?.hostId);

      const first = await call('/api/v1/hosts/self', {
        method: 'DELETE',
        token: bootAssertion(key.privateKey, hostId),
      });
      expect(first.status).toBe(204);

      // A fresh assertion, because the first one's `jti` is burned.
      const second = await call('/api/v1/hosts/self', {
        method: 'DELETE',
        token: bootAssertion(key.privateKey, hostId),
      });
      expect(second.status).toBe(204);

      const host = await call(`/api/v1/hosts/${hostId}`, { token: user.sessionToken });
      expect(host.body?.unpairedAt).toBeTruthy();
    });

    it('refuses a replayed assertion', async () => {
      const minted = await mintPairingToken();
      const key = hostKey();
      const registered = await register(minted.secret, key);
      const assertion = bootAssertion(key.privateKey, hostIdSchema.parse(registered.body?.hostId));

      const first = await call('/api/v1/hosts/self', { method: 'DELETE', token: assertion });
      const replay = await call('/api/v1/hosts/self', { method: 'DELETE', token: assertion });

      expect(first.status).toBe(204);
      expect(replay.status).toBe(401);
      expect(replay.body?.code).toBe('HOSTS_005');
    });

    it('refuses an assertion signed by a key this host does not hold', async () => {
      const minted = await mintPairingToken();
      const key = hostKey();
      const registered = await register(minted.secret, key);
      const stranger = hostKey();

      const forged = await call('/api/v1/hosts/self', {
        method: 'DELETE',
        token: bootAssertion(stranger.privateKey, hostIdSchema.parse(registered.body?.hostId)),
      });

      expect(forged.status).toBe(401);
      expect(forged.body?.code).toBe('HOSTS_005');
    });

    it('cannot reach a route a person’s credential is for', async () => {
      const minted = await mintPairingToken();
      const key = hostKey();
      const registered = await register(minted.secret, key);

      const listed = await call('/api/v1/hosts', {
        token: bootAssertion(key.privateKey, hostIdSchema.parse(registered.body?.hostId)),
      });

      // A machine holds no permissions of its own, so `hosts:read` refuses it.
      expect(listed.status).toBe(403);
      expect(listed.body?.code).toBe('TOKEN_005');
    });

    it('refuses a session cookie on the host-only route', async () => {
      const refused = await call('/api/v1/hosts/self', {
        method: 'DELETE',
        token: user.sessionToken,
      });

      expect(refused.status).toBe(401);
      expect(refused.body?.code).toBe('HOSTS_005');
    });
  });

  /**
   * The four side tables a host's metadata lives in. Their writes are raw SQL —
   * upserts, keyset reads, batched deletes — so nothing but a real Postgres
   * checks them. The heartbeat and the connect go through `HostPresencePort`,
   * the same entry the runner link calls.
   */
  describe('host metadata', () => {
    let hostId: HostId;
    let presence: HostPresencePort;
    let metadata: HostMetadataRepositoryPort;

    const rows = async (sql: string, params: unknown[] = []) =>
      (await dataSource.query(sql, params)) as Record<string, unknown>[];
    const kinds = async () =>
      (
        await rows(
          `SELECT "kind" FROM "host_event" WHERE "hostId" = $1 ORDER BY "occurredAt" DESC, "id" DESC`,
          [hostId],
        )
      ).map((row) => row.kind);

    beforeAll(async () => {
      presence = app.get<HostPresencePort>(HOST_PRESENCE);
      metadata = app.get<HostMetadataRepositoryPort>(HOST_METADATA_REPOSITORY);
      const minted = await mintPairingToken('Metadata box');
      const registered = await register(minted.secret, hostKey());
      expect(registered.status, JSON.stringify(registered.body)).toBe(201);
      hostId = hostIdSchema.parse(registered.body?.hostId);
    });

    it('registers an inventory and a paired entry, and no presence until the link reports', async () => {
      const [inventory] = await rows(
        `SELECT "platform", "hostname", "facts" FROM "host_inventory" WHERE "hostId" = $1`,
        [hostId],
      );
      expect(inventory).toMatchObject({ platform: 'macos', hostname: 'devbox.local' });
      expect(inventory?.facts).toEqual(FACTS);
      expect(
        await rows(`SELECT 1 FROM "host_presence" WHERE "hostId" = $1`, [hostId]),
      ).toHaveLength(0);
      expect(await kinds()).toEqual(['paired']);
    });

    it('keeps one presence row across heartbeats, and answers the newest free disk', async () => {
      const [before] = await rows(`SELECT "changedAt" FROM "host_inventory" WHERE "hostId" = $1`, [
        hostId,
      ]);

      expect(
        await presence.observe(hostId, {
          facts: { ...FACTS, diskFreeBytes: 100 },
          loadAverage: 1.5,
        }),
      ).toBe('recorded');
      expect(
        await presence.observe(hostId, {
          facts: { ...FACTS, diskFreeBytes: 99 },
          roundTripMillis: 12,
        }),
      ).toBe('recorded');

      expect(
        await rows(`SELECT 1 FROM "host_presence" WHERE "hostId" = $1`, [hostId]),
      ).toHaveLength(1);
      const host = await call(`/api/v1/hosts/${hostId}`, { token: user.sessionToken });
      expect(host.status).toBe(200);
      expect(host.body).toMatchObject({ online: true, status: 'idle' });
      // A value a beat did not report keeps what is on file.
      expect(host.body?.vitals).toMatchObject({
        diskFreeBytes: 99,
        loadAverage: 1.5,
        roundTripMillis: 12,
      });
      expect(host.body?.capabilities).toMatchObject({ diskFreeBytes: 99 });

      // Free disk moving is presence, not a change to the machine.
      const [after] = await rows(`SELECT "changedAt" FROM "host_inventory" WHERE "hostId" = $1`, [
        hostId,
      ]);
      expect(after?.changedAt).toEqual(before?.changedAt);
      expect(await kinds()).toEqual(['paired']);
    });

    it('records nothing for a host whose owner is banned, and again once they are not', async () => {
      // A hello always asks after the owner (a heartbeat trusts the last answer
      // for a minute), so the ban is seen at once here.
      const hello = () => presence.observe(hostId, { facts: FACTS, connectedAt: new Date() });
      await dataSource.query(`UPDATE "user" SET "banned" = true WHERE "id" = $1`, [user.id]);
      try {
        expect(await hello()).toBe('owner_refused');
      } finally {
        await dataSource.query(`UPDATE "user" SET "banned" = false WHERE "id" = $1`, [user.id]);
      }
      expect(await hello()).toBe('recorded');
    });

    it('logs a changed fact with its diff, and a newly known one as nothing', async () => {
      // Registration did not report a CPU count: learning it is not a change.
      await presence.observe(hostId, { facts: { ...FACTS, cpus: 8 } });
      expect(await kinds()).toEqual(['paired']);
      const [learned] = await rows(`SELECT "cpuCount" FROM "host_inventory" WHERE "hostId" = $1`, [
        hostId,
      ]);
      expect(learned?.cpuCount).toBe(8);

      await presence.observe(hostId, { facts: { ...FACTS, cpus: 16 } });
      const [entry] = await rows(
        `SELECT "kind", "payload" FROM "host_event" WHERE "hostId" = $1 ORDER BY "occurredAt" DESC, "id" DESC LIMIT 1`,
        [hostId],
      );
      expect(entry).toMatchObject({
        kind: 'facts_changed',
        payload: { changed: { cpuCount: [8, 16] } },
      });
    });

    it('records each address once and puts a move on the timeline', async () => {
      await presence.connectedFrom(hostId, '203.0.113.7', new Date());
      await presence.connectedFrom(hostId, '203.0.113.7', new Date());
      expect(await rows(`SELECT 1 FROM "host_network" WHERE "hostId" = $1`, [hostId])).toHaveLength(
        1,
      );
      expect((await kinds()).filter((kind) => kind === 'network_changed')).toHaveLength(0);

      await presence.connectedFrom(hostId, '198.51.100.9', new Date());
      expect(await rows(`SELECT 1 FROM "host_network" WHERE "hostId" = $1`, [hostId])).toHaveLength(
        2,
      );
      expect((await kinds())[0]).toBe('network_changed');

      const host = await call(`/api/v1/hosts/${hostId}`, { token: user.sessionToken });
      expect(host.body?.network).toMatchObject({ ip: '198.51.100.9' });
    });

    it('pages the timeline newest first, each entry once', async () => {
      const all = await kinds();
      expect(all.length).toBeGreaterThanOrEqual(3);

      const seen: string[] = [];
      let before: string | null = null;
      do {
        const query: string = before ? `?limit=2&before=${encodeURIComponent(before)}` : '?limit=2';
        const page = await call(`/api/v1/hosts/${hostId}/timeline${query}`, {
          token: user.sessionToken,
        });
        expect(page.status, JSON.stringify(page.body)).toBe(200);
        const entries = page.body?.entries as { id: string; kind: string }[];
        expect(entries.length).toBeLessThanOrEqual(2);
        seen.push(...entries.map((entry) => entry.kind));
        before = (page.body?.next as string | null) ?? null;
      } while (before);

      expect(seen).toEqual(all);
    });

    it('retention drops old events and unseen networks, never the current one', async () => {
      await dataSource.query(
        `UPDATE "host_network" SET "firstSeenAt" = now() - interval '100 days', "lastSeenAt" = now() - interval '100 days' WHERE "hostId" = $1`,
        [hostId],
      );
      await dataSource.query(
        `UPDATE "host_event" SET "occurredAt" = now() - interval '200 days' WHERE "hostId" = $1 AND "kind" = 'network_changed'`,
        [hostId],
      );

      expect(
        await metadata.deleteNetworksUnseenSince(
          Time.now().subtract(Duration.days(90)).toDate(),
          5000,
        ),
      ).toBe(1);
      expect(
        await metadata.deleteTimelineBefore(Time.now().subtract(Duration.days(180)).toDate(), 5000),
      ).toBe(1);

      const left = await rows(
        `SELECT n."ip" FROM "host_network" n JOIN "host_presence" p ON p."currentNetworkId" = n."id" WHERE n."hostId" = $1`,
        [hostId],
      );
      expect(left.map((row) => row.ip)).toEqual(['198.51.100.9']);
      expect(await rows(`SELECT 1 FROM "host_network" WHERE "hostId" = $1`, [hostId])).toHaveLength(
        1,
      );
      expect(await kinds()).not.toContain('network_changed');
    });

    // What breaks this: an unpair that takes the network's row before the presence's,
    // against a link that opens and takes them the other way round.
    it('clears the network of a host whose link is opening, with no deadlock', async () => {
      const minted = await mintPairingToken('Unpaired');
      const registered = await register(minted.secret, hostKey());
      const id = hostIdSchema.parse(registered.body?.hostId);
      await presence.observe(id, { facts: FACTS });
      const observation = {
        ip: '198.51.100.77',
        countryCode: null,
        region: null,
        city: null,
        asn: null,
        asnOrg: null,
      };
      await metadata.recordNetwork(
        id,
        observation,
        Time.fromDate(new Date()).subtract(Duration.minutes(1)).toDate(),
      );

      let cleared: Promise<void> | undefined;
      await dataSource.transaction(async (link) => {
        await link.query(`SELECT 1 FROM "host_presence" WHERE "hostId" = $1 FOR UPDATE`, [id]);
        cleared = dataSource.transaction((unpair) =>
          app.get(HostMetadataRepository).clearCurrentNetwork(unpair, id),
        );
        await expect.poll(() => sessionsWaitingForALock(dataSource)).toBe(1);
        await link.query(`UPDATE "host_network" SET "updatedAt" = now() WHERE "hostId" = $1`, [id]);
      });
      await cleared;
      expect(
        await rows(`SELECT "currentNetworkId" FROM "host_presence" WHERE "hostId" = $1`, [id]),
      ).toEqual([{ currentNetworkId: null }]);
      // A link whose host was unpaired while it opened leaves no current network behind.
      let late: ReturnType<typeof metadata.recordNetwork> | undefined;
      await dataSource.transaction(async (unpair) => {
        await unpair.query(`SELECT 1 FROM "host_presence" WHERE "hostId" = $1 FOR UPDATE`, [id]);
        late = metadata.recordNetwork(id, observation, new Date());
        await expect.poll(() => sessionsWaitingForALock(dataSource)).toBe(1);
        await unpair.query(`UPDATE "host" SET "unpairedAt" = now() WHERE "id" = $1`, [id]);
      });
      expect((await late)?.isNone()).toBe(true);
      expect(
        await rows(`SELECT "currentNetworkId" FROM "host_presence" WHERE "hostId" = $1`, [id]),
      ).toEqual([{ currentNetworkId: null }]);
      // Only that host's: this one is still on its network.
      expect(
        await rows(
          `SELECT 1 FROM "host_presence" WHERE "hostId" = $1 AND "currentNetworkId" IS NOT NULL`,
          [hostId],
        ),
      ).toHaveLength(1);
    });

    describe('an address in the timeline', () => {
      const LEFT = '203.0.113.7';
      const NOW_ON = '198.51.100.9';
      const cutoff = () => Time.fromDate(new Date()).subtract(Duration.days(90)).toDate();
      const place = { countryCode: 'ES', city: 'Barcelona', asn: 24940 };
      let movedHost: HostId;
      let otherHost: string;

      const anotherHost = async (name: string) => {
        const minted = await mintPairingToken(name);
        const registered = await register(minted.secret, hostKey());
        expect(registered.status, JSON.stringify(registered.body)).toBe(201);
        const id = hostIdSchema.parse(registered.body?.hostId);
        await presence.observe(id, { facts: FACTS });
        return id;
      };
      const move = (id: string, from: string, to: string) =>
        dataSource.query(
          `INSERT INTO "host_event" ("hostId", "kind", "payload") VALUES ($1, 'network_changed', $2)`,
          [id, JSON.stringify({ from: { ip: from, ...place }, to: { ip: to, ...place } })],
        );
      const network = (id: string, ip: string, daysAgo: number) =>
        dataSource.query(
          `INSERT INTO "host_network" ("hostId", "ip", "firstSeenAt", "lastSeenAt")
           VALUES ($1, $2, now() - interval '300 days', now() - $3 * interval '1 day')
           RETURNING "id"`,
          [id, ip, daysAgo],
        );
      const moves = async (id: string) =>
        (
          await rows(
            `SELECT "payload" FROM "host_event"
              WHERE "hostId" = $1 AND "kind" = 'network_changed' ORDER BY "id"`,
            [id],
          )
        ).map((row) => row.payload as { from: { ip?: string }; to: { ip?: string } });

      beforeEach(async () => {
        await dataSource.query(`DELETE FROM "host_event" WHERE "kind" = 'network_changed'`);
        movedHost = await anotherHost('Moved box');
        otherHost = await anotherHost('Other box');
      });

      // Regression: a move kept its addresses for the timeline's 180 days, twice
      // what the networks themselves are kept for.
      it('goes once its host was last seen on it before the cutoff, and only the address', async () => {
        await network(movedHost, LEFT, 91);
        await network(movedHost, NOW_ON, 89);
        // The same address, still used by a host of its own.
        await network(otherHost, LEFT, 1);
        await move(movedHost, LEFT, NOW_ON);
        await move(otherHost, LEFT, '192.0.2.1');

        expect(await metadata.clearTimelineAddressesUnseenSince(cutoff(), 5000)).toBe(2);

        expect(await moves(movedHost)).toEqual([{ from: place, to: { ip: NOW_ON, ...place } }]);
        // No network row is left for the other end of this one: it was purged.
        expect(await moves(otherHost)).toEqual([{ from: { ip: LEFT, ...place }, to: place }]);
        expect(await metadata.clearTimelineAddressesUnseenSince(cutoff(), 5000)).toBe(0);
      });

      it('stays while its host is on it, and goes when the host itself was not seen since', async () => {
        const [current] = await network(movedHost, NOW_ON, 200);
        await dataSource.query(
          `UPDATE "host_presence" SET "currentNetworkId" = $2 WHERE "hostId" = $1`,
          [movedHost, current.id],
        );
        await move(movedHost, LEFT, NOW_ON);

        await metadata.clearTimelineAddressesUnseenSince(cutoff(), 5000);
        expect(await moves(movedHost)).toEqual([{ from: place, to: { ip: NOW_ON, ...place } }]);

        await dataSource.query(
          `UPDATE "host_presence" SET "lastSeenAt" = now() - interval '91 days' WHERE "hostId" = $1`,
          [movedHost],
        );
        await metadata.clearTimelineAddressesUnseenSince(cutoff(), 5000);
        expect(await moves(movedHost)).toEqual([{ from: place, to: place }]);
      });

      describe('of a host that was on one link for longer than addresses are kept', () => {
        const lastBeat = Time.fromDate(new Date()).subtract(Duration.hours(1)).toDate();
        const seenAt = async (ip: string) =>
          (
            await rows(
              `SELECT "lastSeenAt" FROM "host_network" WHERE "hostId" = $1 AND "ip" = $2`,
              [movedHost, ip],
            )
          )[0]?.lastSeenAt;

        // The link opened 100 days ago, and its host's last heartbeat was an hour ago.
        beforeEach(async () => {
          const opened = Time.fromDate(new Date()).subtract(Duration.days(100)).toDate();
          await presence.connectedFrom(movedHost, LEFT, opened);
          await dataSource.query(
            `UPDATE "host_presence" SET "lastSeenAt" = $2 WHERE "hostId" = $1`,
            [movedHost, lastBeat],
          );
        });

        // Regression: a network was dated by when its link opened, so an address left
        // this minute was cleared the same night.
        it('is kept from the last heartbeat before the move, not from when the link opened', async () => {
          const connectedAt = new Date();
          await presence.observe(movedHost, { facts: FACTS, connectedAt });
          await presence.connectedFrom(movedHost, NOW_ON, connectedAt);

          expect(await seenAt(LEFT)).toEqual(lastBeat);
          await metadata.deleteNetworksUnseenSince(cutoff(), 5000);
          expect(await seenAt(LEFT)).toEqual(lastBeat);
          await metadata.clearTimelineAddressesUnseenSince(cutoff(), 5000);
          const [moved] = await moves(movedHost);
          expect(moved).toMatchObject({ from: { ip: LEFT }, to: { ip: NOW_ON } });
        });

        it('is kept from the last heartbeat before the host was unpaired', async () => {
          const removed = await call(`/api/v1/hosts/${movedHost}`, {
            method: 'DELETE',
            token: user.sessionToken,
          });
          expect(removed.status, JSON.stringify(removed.body)).toBeLessThan(300);

          expect(await seenAt(LEFT)).toEqual(lastBeat);
        });

        it('is not dated by a heartbeat, which opens no link', async () => {
          const before = await seenAt(LEFT);
          await presence.observe(movedHost, { facts: FACTS });
          expect(await seenAt(LEFT)).toEqual(before);
        });
      });

      it('goes a batch at a time', async () => {
        for (let n = 0; n < 3; n += 1) await move(movedHost, LEFT, NOW_ON);

        expect(await metadata.clearTimelineAddressesUnseenSince(cutoff(), 2)).toBe(2);
        expect(await metadata.clearTimelineAddressesUnseenSince(cutoff(), 2)).toBe(1);
        expect(await moves(movedHost)).toEqual(Array(3).fill({ from: place, to: place }));
      });
    });

    it('writes presence only for a paired host, in one statement that is also the check', async () => {
      const presenceOf = () =>
        rows(
          `SELECT "loadAverage"::float8 AS "loadAverage", "roundTripMillis" FROM "host_presence" WHERE "hostId" = $1`,
          [hostId],
        );
      await dataSource.query(`DELETE FROM "host_presence" WHERE "hostId" = $1`, [hostId]);

      // Inserts, then updates, keeping what a later report leaves out.
      expect(await metadata.recordVitalsIfPaired(hostId, { loadAverage: 0.5 }, new Date())).toBe(
        true,
      );
      expect(await presenceOf()).toEqual([{ loadAverage: 0.5, roundTripMillis: null }]);
      expect(await metadata.recordVitalsIfPaired(hostId, { roundTripMillis: 7 }, new Date())).toBe(
        true,
      );
      expect(await presenceOf()).toEqual([{ loadAverage: 0.5, roundTripMillis: 7 }]);

      // A host nobody paired, and one unpaired since: nothing is written.
      expect(
        await metadata.recordVitalsIfPaired(
          testId('e0e0e0e0-0000-4000-8000-000000000000'),
          { loadAverage: 9 },
          new Date(),
        ),
      ).toBe(false);
      await dataSource.query(`UPDATE "host" SET "unpairedAt" = now() WHERE "id" = $1`, [hostId]);
      try {
        expect(await metadata.recordVitalsIfPaired(hostId, { loadAverage: 9 }, new Date())).toBe(
          false,
        );
        expect(await presence.observe(hostId, { facts: FACTS })).toBe('unpaired');
        expect(await presenceOf()).toEqual([{ loadAverage: 0.5, roundTripMillis: 7 }]);
      } finally {
        await dataSource.query(`UPDATE "host" SET "unpairedAt" = NULL WHERE "id" = $1`, [hostId]);
      }
    });

    it('answers a heartbeat whose inventory is unchanged with one statement', async () => {
      // The first beat after the hello records what this process last saw.
      await presence.observe(hostId, { facts: FACTS });
      const spy = vi.spyOn(PostgresQueryRunner.prototype, 'query');
      try {
        expect(await presence.observe(hostId, { facts: FACTS, loadAverage: 0.25 })).toBe(
          'recorded',
        );
        // Only this host's statements: the app's own background work runs beside it.
        const mine = spy.mock.calls.filter(([, parameters]) => (parameters ?? []).includes(hostId));
        expect(mine).toHaveLength(1);
        expect(String(mine[0]?.[0])).toMatch(/INSERT INTO "host_presence"/);
      } finally {
        spy.mockRestore();
      }
    });
  });

  describe('the hosts a cloud session is sent a reply from', () => {
    let presence: HostPresencePort;
    let accounts: HostClaudeAccountsPort;

    const signedIn = (claudeAccount?: string) => ({
      facts: claudeAccount ? { ...FACTS, claudeAccount } : FACTS,
    });

    async function pairedHost(name: string): Promise<HostId> {
      const registered = await register((await mintPairingToken(name)).secret, hostKey(), name);
      expect(registered.status, JSON.stringify(registered.body)).toBe(201);
      return hostIdSchema.parse(registered.body?.hostId);
    }

    beforeAll(() => {
      presence = app.get<HostPresencePort>(HOST_PRESENCE);
      accounts = app.get<HostClaudeAccountsPort>(HOST_CLAUDE_ACCOUNTS);
    });

    it('reads the account a heartbeat reported after pairing, and lists only the owner’s hosts on it', async () => {
      const started = await pairedHost('Cloud starter');
      const twin = await pairedHost('Cloud twin');
      const elsewhere = await pairedHost('Other account');
      // Registration reported no account; each sign-in arrives on a heartbeat.
      await presence.observe(started, signedIn('ana@example.com'));
      await presence.observe(twin, signedIn('ana@example.com'));
      await presence.observe(elsewhere, signedIn('bea@example.com'));

      // Another person's host on the same claude.ai account is never one.
      const stranger = await signUp(`stranger-${randomUUID()}@example.com`);
      const key = hostKey();
      const strangerHost = newId<HostId>();
      await dataSource.query(
        `INSERT INTO "host" ("id", "ownerUserId", "name", "publicKey", "publicKeyFingerprint")
         VALUES ($1, $2, 'Stranger box', $3, $4)`,
        [strangerHost, stranger.id, key.base64, key.fingerprint],
      );
      await presence.observe(strangerHost, signedIn('ana@example.com'));

      // Breaks if the account is read off the row (the facts at pairing),
      // or the owner's filter lets another person's host through.
      const listed = await accounts.signedInLike(started, user.id);
      expect(listed[0]).toBe(started);
      expect(listed).toContain(twin);
      expect(listed).not.toContain(elsewhere);
      expect(listed).not.toContain(strangerHost);
    });

    it('lists nothing for a starting host that signed out or was unpaired', async () => {
      const started = await pairedHost('Signed out');
      await presence.observe(started, signedIn());
      expect(await accounts.signedInLike(started, user.id)).toEqual([]);

      await presence.observe(started, signedIn('ana@example.com'));
      await dataSource.query(`UPDATE "host" SET "unpairedAt" = now() WHERE "id" = $1`, [started]);
      expect(await accounts.signedInLike(started, user.id)).toEqual([]);
    });
  });

  describe('concurrent writes of one host', () => {
    /** A freshly paired host and two copies of it, both loaded before either is saved. */
    async function twoCopies() {
      const minted = await mintPairingToken();
      const registered = await register(minted.secret, hostKey());
      const hostId = hostIdSchema.parse(registered.body?.hostId);
      const [first, second] = await Promise.all([
        hosts.findOneByIdForMachine(hostId),
        hosts.findOneByIdForMachine(hostId),
      ]);
      return { hostId, first: first.unwrap(), second: second.unwrap() };
    }

    async function row(hostId: HostId) {
      const [found]: { name: string; unpairedAt: Date | null; version: number }[] =
        await dataSource.query(`SELECT name, "unpairedAt", version FROM host WHERE id = $1`, [
          hostId,
        ]);
      return found;
    }

    async function unpairedOwed(hostId: HostId) {
      const [timeline]: { count: number }[] = await dataSource.query(
        `SELECT count(*)::int AS count FROM host_event WHERE "hostId" = $1 AND kind = 'unpaired'`,
        [hostId],
      );
      const [outbox]: { count: number }[] = await dataSource.query(
        `SELECT count(*)::int AS count FROM outbox_message
          WHERE "aggregateId" = $1 AND "eventName" = 'HostUnpairedDomainEvent'`,
        [hostId],
      );
      return { timeline: timeline.count, events: outbox.count };
    }

    it('refuses a rename loaded before an unpair, so the host stays unpaired', async () => {
      const { hostId, first: renaming, second: unpairing } = await twoCopies();

      unpairing.unpair(new Date());
      await hosts.save(unpairing);
      renaming.rename('Renamed box', new Date());

      await expect(hosts.save(renaming)).rejects.toMatchObject({
        code: 'GENERIC.VERSION_CONFLICT',
      });
      const stored = await row(hostId);
      expect(stored.unpairedAt).not.toBeNull();
      expect(stored.name).not.toBe('Renamed box');
      expect(stored.version).toBe(2);
    });

    it('dates a rename once, on the row and on its timeline entry', async () => {
      const { hostId, first: renaming } = await twoCopies();
      const at = new Date('2026-12-01T10:00:00.123Z');
      renaming.rename('Renamed box', at);
      await hosts.save(renaming);

      const [dated] = await dataSource.query(
        `SELECT host."updatedAt", event."occurredAt"
           FROM "host" host JOIN "host_event" event ON event."hostId" = host."id"
          WHERE host."id" = $1 AND event."kind" = 'renamed'`,
        [hostId],
      );
      expect(dated).toEqual({ updatedAt: at, occurredAt: at });
    });

    it('unpairs once when the console and the machine race, with one event and one timeline entry', async () => {
      const { hostId, first: fromConsole, second: fromMachine } = await twoCopies();

      const at = new Date('2026-12-01T10:00:00.123Z');
      fromConsole.unpair(at);
      fromMachine.unpair(new Date());
      await hosts.save(fromConsole);
      await expect(hosts.save(fromMachine)).rejects.toMatchObject({
        code: 'GENERIC.VERSION_CONFLICT',
      });

      expect(await unpairedOwed(hostId)).toEqual({ timeline: 1, events: 1 });
      // The entry is dated when the host was unpaired, as the row is, not when it was written.
      const [entry] = await dataSource.query(
        `SELECT "occurredAt" FROM "host_event" WHERE "hostId" = $1 AND "kind" = 'unpaired'`,
        [hostId],
      );
      expect(entry.occurredAt).toEqual(at);
      expect((await row(hostId)).unpairedAt).toEqual(at);
    });
  });

  /**
   * What breaks these: a revocation that writes the whole row it loaded. The token
   * then reads as never spent, and a machine retrying its registration is refused
   * the host it already created.
   */
  describe('revoking a pairing token while a machine redeems it', () => {
    /** Has a machine redeem the token right after the next command loaded it. */
    function redeemOnceLoaded(secret: string, key: ReturnType<typeof hostKey>) {
      const tokens = app.get<HostPairingTokenRepositoryPort>(HOST_PAIRING_TOKEN_REPOSITORY);
      const load = tokens.findOneById.bind(tokens);
      vi.spyOn(tokens, 'findOneById').mockImplementationOnce(async (scope, id) => {
        const loaded = await load(scope, id);
        expect((await register(secret, key)).status).toBe(201);
        return loaded;
      });
    }

    async function expectSpentAndRevoked(
      id: string,
      secret: string,
      key: ReturnType<typeof hostKey>,
    ) {
      const [row] = await dataSource.query(
        `SELECT "redeemedAt", "redeemedHostId", "redeemedFromIp", "revokedAt"
           FROM "host_pairing_token" WHERE "id" = $1`,
        [id],
      );
      expect(row).toEqual({
        redeemedAt: expect.any(Date),
        redeemedHostId: expect.any(String),
        redeemedFromIp: expect.any(String),
        revokedAt: expect.any(Date),
      });
      const retried = await register(secret, key);
      expect(retried.status).toBe(201);
      expect(retried.body?.hostId).toBe(row.redeemedHostId);
    }

    it('keeps the host it paired when the owner revokes it', async () => {
      const minted = await mintPairingToken();
      const key = hostKey();
      redeemOnceLoaded(minted.secret, key);

      const revoked = await call(`/api/v1/hosts/pairing/${minted.id}`, {
        method: 'DELETE',
        token: user.sessionToken,
      });

      expect(revoked.status).toBe(204);
      await expectSpentAndRevoked(minted.id, minted.secret, key);
    });

    it('keeps the host it paired when a new token replaces it', async () => {
      const minted = await mintPairingToken();
      const key = hostKey();
      redeemOnceLoaded(minted.secret, key);

      const replaced = await call('/api/v1/hosts/pairing', {
        method: 'POST',
        token: user.sessionToken,
        body: { name: 'Dev box', replaces: minted.id },
      });

      expect(replaced.status).toBe(201);
      await expectSpentAndRevoked(minted.id, minted.secret, key);
    });
  });

  // Pre-account squatting where the deployment delivered no email when the
  // host was paired: the gate let the squatter through (no address could be
  // verified), and the operator configured SMTP afterwards, so the real owner
  // could reset. Regression: the squatter's host survived the reset, and the
  // owner's console drove sessions on the squatter's machine.
  describe('a password reset', () => {
    /** Mint as `owner` on a deployment that delivers no email, as it did before SMTP. */
    async function mintWithoutDelivery(owner: { sessionToken: string }, name: string) {
      const capabilities = app.get(CapabilitiesService, { strict: false });
      const has = capabilities.has.bind(capabilities);
      const spy = vi
        .spyOn(capabilities, 'has')
        .mockImplementation((capability: string) =>
          capability === 'email_delivery' ? false : has(capability),
        );
      try {
        const created = await call('/api/v1/hosts/pairing', {
          method: 'POST',
          token: owner.sessionToken,
          body: { name },
        });
        expect(created.status, JSON.stringify(created.body)).toBe(201);
        const installCommand = created.body?.installCommand as string;
        return {
          id: created.body?.id as string,
          secret: /OPPENHEIMER_REGISTRATION_TOKEN=(\S+)/.exec(installCommand)?.[1] as string,
        };
      } finally {
        spy.mockRestore();
      }
    }

    /** "Forgot password", followed through: the reset link's token, then the new password. */
    async function resetPassword(account: { id: string; email: string }) {
      const requested = await fetch(`${baseUrl}/api/auth/request-password-reset`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: account.email, redirectTo: 'http://localhost:3000/reset' }),
      });
      expect(requested.ok).toBe(true);
      const [verification]: { identifier: string }[] = await dataSource.query(
        `SELECT "identifier" FROM "verification"
          WHERE "value" = $1 AND "identifier" LIKE 'reset-password:%'`,
        [account.id],
      );
      const reset = await fetch(`${baseUrl}/api/auth/reset-password`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          token: verification.identifier.slice('reset-password:'.length),
          newPassword: 'Integration-test-password-2',
        }),
      });
      expect(reset.ok).toBe(true);
    }

    async function hostRow(hostId: HostId) {
      const [row]: { unpairedAt: Date | null; issuedVerified: boolean }[] = await dataSource.query(
        'SELECT "unpairedAt", "issuedVerified" FROM "host" WHERE "id" = $1',
        [hostId],
      );
      return row;
    }

    /** Every listener of the reset ran: the outbox row is processed. */
    async function resetDelivered(userId: UserId) {
      await vi.waitFor(async () => {
        const rows: { status: string }[] = await dataSource.query(
          `SELECT "status" FROM "outbox_message"
            WHERE "eventName" = 'PasswordResetDomainEvent' AND "aggregateId" = $1`,
          [userId],
        );
        expect(rows.map((row) => row.status)).toEqual(['processed']);
      });
    }

    it('unpairs a host an unverified account paired, and closes its link', async () => {
      const owner = await signUp('reset-unverified-host@example.com', { verified: false });
      const paired = await mintWithoutDelivery(owner, 'Squatted box');
      const registered = await register(paired.secret, hostKey());
      expect(registered.status, JSON.stringify(registered.body)).toBe(201);
      const hostId = hostIdSchema.parse(registered.body?.hostId);
      expect(await hostRow(hostId)).toEqual({ unpairedAt: null, issuedVerified: false });

      await resetPassword(owner);

      await vi.waitFor(async () => {
        expect((await hostRow(hostId)).unpairedAt).not.toBeNull();
      });
      // The unpair is Remove host's: `HostUnpaired` is what closes the link.
      await vi.waitFor(async () => {
        const rows: { status: string }[] = await dataSource.query(
          `SELECT "status" FROM "outbox_message"
            WHERE "eventName" = 'HostUnpairedDomainEvent' AND "aggregateId" = $1`,
          [hostId],
        );
        expect(rows.map((row) => row.status)).toEqual(['processed']);
      });
    });

    it('revokes an unspent pairing token an unverified account minted', async () => {
      const owner = await signUp('reset-unverified-token@example.com', { verified: false });
      const unspent = await mintWithoutDelivery(owner, 'Not yet paired');

      await resetPassword(owner);
      await resetDelivered(owner.id);

      const [row]: { revokedAt: Date | null }[] = await dataSource.query(
        'SELECT "revokedAt" FROM "host_pairing_token" WHERE "id" = $1',
        [unspent.id],
      );
      expect(row.revokedAt).not.toBeNull();
      expect((await register(unspent.secret, hostKey())).status).toBe(401);
    });

    // A real owner's reset costs them nothing they paired from a proven address.
    it('leaves a host paired from a verified address paired', async () => {
      const owner = await signUp('reset-verified-host@example.com');
      const minted = await call('/api/v1/hosts/pairing', {
        method: 'POST',
        token: owner.sessionToken,
        body: { name: 'Kept box' },
      });
      expect(minted.status).toBe(201);
      const secret = /OPPENHEIMER_REGISTRATION_TOKEN=(\S+)/.exec(
        minted.body?.installCommand as string,
      )?.[1] as string;
      const registered = await register(secret, hostKey());
      const hostId = hostIdSchema.parse(registered.body?.hostId);

      await resetPassword(owner);
      await resetDelivered(owner.id);

      expect(await hostRow(hostId)).toEqual({ unpairedAt: null, issuedVerified: true });
    });
  });

  describe('scoping', () => {
    it('does not show one person’s host to another', async () => {
      const minted = await mintPairingToken();
      const registered = await register(minted.secret, hostKey());
      const stranger = await signUp('host-stranger@example.com');

      const listed = await call('/api/v1/hosts', { token: stranger.sessionToken });
      const hosts = rowsWithId.parse(listed.body);
      expect(hosts.some((host) => host.id === registered.body?.hostId)).toBe(false);

      // And the detail route agrees with the list, because both read through the
      // same scoped query.
      const detail = await call(`/api/v1/hosts/${registered.body?.hostId}`, {
        token: stranger.sessionToken,
      });
      expect(detail.status).toBe(404);
      expect(detail.body?.code).toBe('HOSTS_001');
    });

    it('does not show one person’s pairing tokens to another', async () => {
      const minted = await mintPairingToken('Private box');
      const stranger = await signUp('token-stranger@example.com');

      const listed = await call('/api/v1/hosts/pairing', { token: stranger.sessionToken });
      const tokens = rowsWithId.parse(listed.body);
      expect(tokens.some((token) => token.id === minted.id)).toBe(false);
    });
  });
});

/** An `EmailService` whose every send succeeds and goes nowhere. */
function deliveredNowhere(): EmailService {
  return new Proxy(emailServiceFake(), {
    get: (_target, key) =>
      typeof key === 'string' && key.startsWith('send') ? async () => undefined : undefined,
  });
}
