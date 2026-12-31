/**
 * Several accounts on one device, end to end through the real Better Auth,
 * Postgres and Redis: the account selection middleware mounted as `main.ts`
 * mounts it, the `multiSession` cookies, and the device-accounts façade.
 * One cookie jar stands for one browser. The middleware's branches one by one are
 * `account-selection.adapter.spec.ts`.
 */
import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { systemClock } from '@oppenheimer/backend-core';
import type { UserId } from '@oppenheimer/shared';
import { DataSource } from 'typeorm';
import { useTestDatabase, useTestRedis } from '../../__tests__/integration-services';

/** A browser's cookies: what `Set-Cookie` writes, sent back on every request. */
class CookieJar {
  private readonly cookies = new Map<string, string>();

  absorb(response: Response): void {
    for (const line of response.headers.getSetCookie()) {
      const [pair, ...attributes] = line.split(';');
      const eq = pair.indexOf('=');
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      const expired = attributes.some((a) => /^\s*max-age=0\s*$/i.test(a));
      if (expired || value === '') this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
  }

  header(): string {
    return [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ');
  }

  names(): string[] {
    return [...this.cookies.keys()];
  }

  drop(predicate: (name: string) => boolean): void {
    for (const name of this.names()) if (predicate(name)) this.cookies.delete(name);
  }

  get(name: string): string | undefined {
    return this.cookies.get(name);
  }
}

const MAIN = 'better-auth.session_token';
const isMulti = (name: string) => name.startsWith(`${MAIN}_multi-`);

describe('Several accounts on one device (integration)', () => {
  let app: INestApplication;
  let baseUrl: string;
  let dataSource: DataSource;

  beforeAll(async () => {
    await useTestDatabase();
    await useTestRedis();
    process.env.BETTER_AUTH_SECRET = 'integration-test-secret-value-32-chars';

    const { AppModule } = await import('../../app.module');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication({ bodyParser: false });

    const { VersioningType } = await import('@nestjs/common');
    const { AllExceptionsFilter, SanitizePipe } = await import('@oppenheimer/backend-core');
    const { ZodValidationPipe } = await import('nestjs-zod');
    const { betterAuthAccountSelection } = await import(
      '../infrastructure/account-selection.adapter'
    );

    // As `main.ts`: mounted before the app initializes, so ahead of Better
    // Auth's handler and of every guard.
    app.use(betterAuthAccountSelection(new AllExceptionsFilter(), systemClock));
    app.setGlobalPrefix('api');
    app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
    app.useGlobalPipes(new SanitizePipe(), new ZodValidationPipe());

    await app.listen(0);
    baseUrl = (await app.getUrl()).replace('[::1]', '127.0.0.1');
    dataSource = moduleRef.get(DataSource);
  }, 180000);

  afterAll(async () => {
    await app?.close();
  });

  async function call(
    jar: CookieJar,
    path: string,
    init: {
      method?: string;
      account?: string;
      headers?: Record<string, string>;
      body?: unknown;
    } = {},
  ): Promise<Response> {
    const response = await fetch(`${baseUrl}${path}`, {
      method: init.method ?? 'GET',
      headers: {
        accept: 'application/json',
        cookie: jar.header(),
        ...(init.account ? { 'x-oppenheimer-account': init.account } : {}),
        ...(init.body ? { 'content-type': 'application/json' } : {}),
        ...init.headers,
      },
      body: init.body ? JSON.stringify(init.body) : undefined,
    });
    jar.absorb(response);
    return response;
  }

  async function signUp(jar: CookieJar, init: { account?: string } = {}) {
    const email = `device-${randomUUID()}@example.com`;
    const response = await call(jar, '/api/auth/sign-up/email', {
      method: 'POST',
      account: init.account,
      body: {
        email,
        password: 'Integration-test-password-1',
        name: 'Device Account',
        firstName: 'Device',
        lastName: 'Account',
      },
    });
    expect(response.ok).toBe(true);
    const { user } = (await response.json()) as { user: { id: string } };
    // The bearer plugin answers the signed value, `<token>.<signature>`.
    const signed = decodeURIComponent(response.headers.get('set-auth-token') as string);
    return { id: user.id, email, token: signed.slice(0, signed.lastIndexOf('.')), signed };
  }

  async function me(jar: CookieJar, account?: string) {
    const response = await call(jar, '/api/v1/users/me', { account });
    return { status: response.status, body: (await response.json()) as Record<string, unknown> };
  }

  type Listed = { userId: UserId; isDefault: boolean; sessionExpired: boolean; workspace: unknown };
  async function listed(jar: CookieJar, account?: string): Promise<Listed[]> {
    const response = await call(jar, '/api/v1/auth/device-accounts', { account });
    expect(response.status).toBe(200);
    return ((await response.json()) as { accounts: Listed[] }).accounts;
  }

  /** Two accounts on one jar: Alice first, then Bob, who is the default. */
  async function twoAccounts() {
    const jar = new CookieJar();
    const alice = await signUp(jar);
    const bob = await signUp(jar);
    return { jar, alice, bob };
  }

  it('keeps both accounts on the device, the latest sign-in the default', async () => {
    const { jar, alice, bob } = await twoAccounts();
    expect(jar.names().filter(isMulti)).toHaveLength(2);
    expect(await listed(jar)).toEqual([
      expect.objectContaining({ userId: alice.id, isDefault: false, sessionExpired: false }),
      expect.objectContaining({ userId: bob.id, isDefault: true, sessionExpired: false }),
    ]);
  });

  // Breaks when the session's active workspace is lost on the way to the list.
  it('lists the workspace each account is in', async () => {
    const { jar, alice, bob } = await twoAccounts();
    const homes: { userId: UserId; slug: string }[] = await dataSource.query(
      `SELECT m."userId", o."slug" FROM "member" m
         JOIN "organization" o ON o."id" = m."organizationId" WHERE m."userId" IN ($1, $2)`,
      [alice.id, bob.id],
    );
    const home = (account: { id: string }) =>
      expect.objectContaining({ slug: homes.find((row) => row.userId === account.id)?.slug });
    expect(homes).toHaveLength(2);

    expect((await listed(jar)).map((account) => account.workspace)).toEqual([
      home(alice),
      home(bob),
    ]);
  });

  it('acts as the account the header names, through Better Auth and the guards alike', async () => {
    const { jar, alice, bob } = await twoAccounts();
    expect((await me(jar)).body.id).toBe(bob.id);
    expect((await me(jar, alice.id)).body.id).toBe(alice.id);
    expect((await me(jar, bob.id)).body.id).toBe(bob.id);

    const session = await call(jar, '/api/auth/get-session', { account: alice.id });
    expect(((await session.json()) as { user: { id: string } }).user.id).toBe(alice.id);
  });

  // Breaks when an unknown account falls back to the main cookie.
  it('answers 401 AUTH_003 for an account not on the device, never the default', async () => {
    const { jar } = await twoAccounts();
    const stranger = await signUp(new CookieJar());
    const answer = await me(jar, stranger.id);
    expect(answer.status).toBe(401);
    expect(answer.body.code).toBe('AUTH_003');
    const auth = await call(jar, '/api/auth/get-session', { account: randomUUID() });
    expect(auth.status).toBe(401);
  });

  it('answers 400 AUTH_004 for a malformed account', async () => {
    const { jar } = await twoAccounts();
    const answer = await me(jar, 'someone');
    expect(answer.status).toBe(400);
    expect(answer.body.code).toBe('AUTH_004');
  });

  // Breaks when a refresh under the header writes the main cookie: Alice's tab
  // would make Alice the account every new tab opens as.
  it('refreshes the acting account’s own cookie, never the main one', async () => {
    const { jar, alice, bob } = await twoAccounts();
    const mainBefore = jar.get(MAIN);
    // Old enough that `get-session` rolls it (past `updateAge`, one day), and
    // out of the cache so the store answers with the moved expiry.
    await dataSource.query(
      `UPDATE "session" SET "expiresAt" = now() + interval '2 days' WHERE "token" = $1`,
      [alice.token],
    );
    const { sessionStore } = await import(
      '../infrastructure/better-auth-secondary-storage.adapter'
    );
    await sessionStore.delete(alice.token);

    const response = await call(jar, '/api/auth/get-session', { account: alice.id });
    expect(response.status).toBe(200);
    const written = response.headers.getSetCookie().map((line) => line.split('=')[0]);
    expect(written).toContain(`${MAIN}_multi-${alice.token.toLowerCase()}`);
    expect(written).not.toContain(MAIN);
    expect(jar.get(MAIN)).toBe(mainBefore);
    expect((await me(jar)).body.id).toBe(bob.id);
  });

  // Breaks when the façade lists a session from before `multiSession` without
  // giving it a cookie: the next sign-in overwrites the main cookie and the
  // first account is gone from the device.
  it('adopts a session from before multiSession, and keeps it past a second sign-in', async () => {
    const jar = new CookieJar();
    const alice = await signUp(jar);
    jar.drop(isMulti);

    expect(await listed(jar)).toEqual([
      expect.objectContaining({ userId: alice.id, isDefault: true }),
    ]);
    expect(jar.names().filter(isMulti)).toEqual([`${MAIN}_multi-${alice.token.toLowerCase()}`]);

    const bob = await signUp(jar);
    expect((await listed(jar)).map((account) => account.userId)).toEqual([alice.id, bob.id]);
    expect((await me(jar, alice.id)).body.id).toBe(alice.id);
  });

  // Breaks when the listing needs the default's session: with the default
  // revoked elsewhere, the console could not find the accounts it still holds.
  it('lists the live accounts and makes one the default when the default’s session is gone', async () => {
    const { jar, alice, bob } = await twoAccounts();
    await dataSource.query(`DELETE FROM "session" WHERE "token" = $1`, [bob.token]);
    const { sessionStore } = await import(
      '../infrastructure/better-auth-secondary-storage.adapter'
    );
    await sessionStore.delete(bob.token);
    expect((await me(jar)).status).toBe(401);

    const response = await call(jar, '/api/v1/auth/device-accounts', { account: bob.id });
    expect(response.status).toBe(200);
    expect(((await response.json()) as { accounts: Listed[] }).accounts).toEqual([
      expect.objectContaining({ userId: alice.id, isDefault: true }),
    ]);
    expect((await me(jar)).body.id).toBe(alice.id);
  });

  // Breaks when an expired cookie alone names its account: a leaked cookie
  // that no longer signs anyone in would still answer their name and email.
  it('names no account to a browser holding only an expired session', async () => {
    const jar = new CookieJar();
    const alice = await signUp(jar);
    await dataSource.query(
      `UPDATE "session" SET "expiresAt" = now() - interval '1 minute' WHERE "token" = $1`,
      [alice.token],
    );
    const { sessionStore } = await import(
      '../infrastructure/better-auth-secondary-storage.adapter'
    );
    await sessionStore.delete(alice.token);
    expect(await listed(jar)).toEqual([]);

    const bob = await signUp(jar);
    expect(await listed(jar)).toEqual([
      expect.objectContaining({ userId: alice.id, sessionExpired: true, isDefault: false }),
      expect.objectContaining({ userId: bob.id, sessionExpired: false, isDefault: true }),
    ]);
    expect((await me(jar, alice.id)).body.code).toBe('AUTH_003');
  });

  it('answers an empty list to a browser with no session cookie', async () => {
    expect(await listed(new CookieJar())).toEqual([]);
  });

  it('lists no session token', async () => {
    const { jar, alice, bob } = await twoAccounts();
    const response = await call(jar, '/api/v1/auth/device-accounts');
    const text = await response.text();
    expect(text).not.toContain(alice.token);
    expect(text).not.toContain(bob.token);
  });

  it('signs one account out and leaves the other signed in', async () => {
    const { jar, alice, bob } = await twoAccounts();
    const response = await call(jar, '/api/v1/auth/device-accounts/sign-out', {
      method: 'POST',
      account: alice.id,
    });
    expect(response.status).toBe(200);
    expect(((await response.json()) as { accounts: Listed[] }).accounts).toEqual([
      expect.objectContaining({ userId: bob.id, isDefault: true }),
    ]);
    expect((await me(jar, alice.id)).status).toBe(401);
    expect((await me(jar)).body.id).toBe(bob.id);
    const [{ count }] = await dataSource.query(
      `SELECT count(*)::int AS count FROM "session" WHERE "token" = $1`,
      [alice.token],
    );
    expect(count).toBe(0);
  });

  it('makes the next account the default when the default signs out', async () => {
    const { jar, alice, bob } = await twoAccounts();
    await call(jar, '/api/v1/auth/device-accounts/sign-out', { method: 'POST', account: bob.id });
    expect((await me(jar)).body.id).toBe(alice.id);
    expect(await listed(jar)).toEqual([
      expect.objectContaining({ userId: alice.id, isDefault: true }),
    ]);
  });

  it('signs every account out of the device', async () => {
    const { jar, alice } = await twoAccounts();
    const response = await call(jar, '/api/v1/auth/device-accounts/sign-out-all', {
      method: 'POST',
      account: alice.id,
    });
    expect(response.status).toBe(204);
    expect(jar.names().filter((name) => name === MAIN || isMulti(name))).toEqual([]);
    expect((await me(jar)).status).toBe(401);
  });

  // A tab acting as Bob that signs in again as Alice is adding an account:
  // the sign-in becomes the default, whatever the header says.
  it('makes a sign-in the default even under another account’s header', async () => {
    const { jar, alice, bob } = await twoAccounts();
    const response = await call(jar, '/api/auth/sign-in/email', {
      method: 'POST',
      account: bob.id,
      body: { email: alice.email, password: 'Integration-test-password-1' },
    });
    expect(response.ok).toBe(true);
    expect((await me(jar)).body.id).toBe(alice.id);
    expect((await listed(jar)).map((account) => account.userId).sort()).toEqual(
      [alice.id, bob.id].sort(),
    );
  });

  it('acts as the account a stream names in its query, under the same rule', async () => {
    const { jar, alice } = await twoAccounts();
    const open = async (account: string) => {
      const controller = new AbortController();
      const response = await fetch(`${baseUrl}/api/v1/events?account=${account}`, {
        headers: { cookie: jar.header(), accept: 'text/event-stream' },
        signal: controller.signal,
      });
      controller.abort();
      return response.status;
    };
    expect(await open(alice.id)).toBe(200);
    expect(await open(randomUUID())).toBe(401);
  });

  it('refuses a bearer credential beside another account’s header with AUTH_005', async () => {
    const { jar, alice, bob } = await twoAccounts();
    const bearer = { authorization: `Bearer ${alice.signed}` };
    const refused = await call(jar, '/api/v1/users/me', { account: bob.id, headers: bearer });
    expect(refused.status).toBe(401);
    expect(((await refused.json()) as { code: string }).code).toBe('AUTH_005');
    const agreed = await call(jar, '/api/v1/users/me', { account: alice.id, headers: bearer });
    expect(((await agreed.json()) as { id: string }).id).toBe(alice.id);
  });

  // Breaks when a bearer session beside the cookies picks the target: Alice's
  // token with Bob's default cookie would sign Bob out and leave Alice live.
  it('refuses a credential on the device-accounts routes and signs no one out', async () => {
    const jar = new CookieJar();
    const alice = await signUp(new CookieJar());
    const bob = await signUp(jar);
    const refused = await call(jar, '/api/v1/auth/device-accounts/sign-out', {
      method: 'POST',
      account: alice.id,
      headers: { authorization: `Bearer ${alice.signed}` },
    });
    expect(refused.status).toBe(403);
    expect(((await refused.json()) as { code: string }).code).toBe('TOKEN_006');
    expect((await me(jar)).body.id).toBe(bob.id);
  });

  it.each([
    '/api/auth/multi-session/list-device-sessions',
    '/api/auth/multi-session/set-active',
    '/api/auth/multi-session/revoke',
  ])('closes %s (404)', async (path) => {
    const { jar, alice } = await twoAccounts();
    const method = path.endsWith('list-device-sessions') ? 'GET' : 'POST';
    const response = await call(jar, path, {
      method,
      body: method === 'POST' ? { sessionToken: alice.token } : undefined,
    });
    expect(response.status).toBe(404);
  });
});
