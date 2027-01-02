/**
 * The desktop app's sign-in through the browser, against a real Better Auth on
 * its memory adapter: who gets a code, and that only the app that asked, once
 * and in time, gets a session for it.
 */
import { createHash, randomBytes } from 'node:crypto';
import { Duration, systemClock } from '@oppenheimer/backend-core';
import { betterAuth } from 'better-auth';
import { memoryAdapter } from 'better-auth/adapters/memory';
import { admin, multiSession } from 'better-auth/plugins';
import { desktopSignIn } from '../infrastructure/desktop-sign-in.util';

const ORIGIN = 'http://localhost:3001';
const SESSION_COOKIE = 'better-auth.session_token';

const secretOf = () => randomBytes(32).toString('base64url');
const challengeOf = (verifier: string) => createHash('sha256').update(verifier).digest('base64url');

function setUp() {
  const db = {
    user: [] as { id: string; banned?: boolean }[],
    session: [] as { token: string; userId: string; impersonatedBy?: string }[],
    account: [],
    verification: [] as { value: string; identifier: string }[],
  };
  const auth = betterAuth({
    baseURL: ORIGIN,
    secret: 'unit-test-secret-value-of-32-chars',
    database: memoryAdapter(db),
    emailAndPassword: { enabled: true },
    plugins: [admin(), multiSession(), desktopSignIn({ clock: systemClock })],
  });

  async function post(path: string, body: unknown, cookie = '') {
    const response = await auth.handler(
      new Request(`${ORIGIN}/api/auth${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: ORIGIN, cookie },
        body: JSON.stringify(body),
      }),
    );
    const cookies = response.headers
      .getSetCookie()
      .map((line) => line.split(';')[0])
      .filter((pair) => !pair.endsWith('='));
    return {
      status: response.status,
      cookies,
      body: (await response.json()) as Record<string, unknown>,
    };
  }

  /** A browser signed in to the console: its cookies. */
  async function browser(): Promise<string> {
    const { cookies } = await post('/sign-up/email', {
      email: `${secretOf()}@example.com`.toLowerCase(),
      password: 'Unit-test-password-1',
      name: 'Ada',
    });
    return cookies.join('; ');
  }

  async function codeFor(challenge: string, cookie: string): Promise<string> {
    const answer = await post('/desktop-sign-in/code', { challenge }, cookie);
    expect(answer.status).toBe(200);
    return answer.body.code as string;
  }

  const exchange = (code: string, verifier: string, cookie = '') =>
    post('/desktop-sign-in/exchange', { code, verifier }, cookie);

  return { db, post, browser, codeFor, exchange };
}

const REFUSED = {
  status: 400,
  cookies: [],
  body: expect.objectContaining({ code: 'DESKTOP_CODE_INVALID' }),
};

describe('signing the desktop app in from the browser', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  // Breaks when the app is handed the browser's own session: signing out of one
  // would end the other.
  it('gives the app a session of its own, for the same account', async () => {
    const { db, browser, codeFor, exchange } = setUp();
    const verifier = secretOf();
    const code = await codeFor(challengeOf(verifier), await browser());

    const answer = await exchange(code, verifier);
    expect(answer.status).toBe(200);
    expect(answer.cookies).toContainEqual(expect.stringMatching(`^${SESSION_COOKIE}=`));
    expect(db.session).toHaveLength(2);
    expect(db.session[1].userId).toBe(db.session[0].userId);
    expect(db.session[1].token).not.toBe(db.session[0].token);
  });

  // Breaks when the exchange stops counting as a sign-in: the app's first account would be lost.
  it('adds the account beside one already in the app', async () => {
    const { browser, codeFor, exchange } = setUp();
    const verifier = secretOf();
    const code = await codeFor(challengeOf(verifier), await browser());
    const { cookies } = await exchange(code, verifier, await browser());
    expect(cookies).toContainEqual(expect.stringMatching(`^${SESSION_COOKIE}_multi-`));
  });

  it('refuses a code without the secret of the app that asked, and spends it', async () => {
    const { db, browser, codeFor, exchange } = setUp();
    const verifier = secretOf();
    const code = await codeFor(challengeOf(verifier), await browser());
    expect(await exchange(code, secretOf())).toEqual(REFUSED);
    expect(await exchange(code, verifier)).toEqual(REFUSED);
    expect(db.session).toHaveLength(1);
  });

  it('takes a code once, also from two requests at the same time', async () => {
    const { db, browser, codeFor, exchange } = setUp();
    const verifier = secretOf();
    const code = await codeFor(challengeOf(verifier), await browser());
    const answers = await Promise.all([exchange(code, verifier), exchange(code, verifier)]);
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 400]);
    expect(db.session).toHaveLength(2);
  });

  it('takes a code for a minute', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { browser, codeFor, exchange } = setUp();
    const verifier = secretOf();
    const cookie = await browser();

    const inTime = await codeFor(challengeOf(verifier), cookie);
    vi.advanceTimersByTime(59_000);
    expect((await exchange(inTime, verifier)).status).toBe(200);

    const late = await codeFor(challengeOf(verifier), cookie);
    vi.advanceTimersByTime(61_000);
    expect(await exchange(late, verifier)).toEqual(REFUSED);
  });

  // A password reset and a sign-out both end the browser's session.
  it('refuses a code whose browser was signed out since', async () => {
    const { db, post, browser, codeFor, exchange } = setUp();
    const verifier = secretOf();
    const cookie = await browser();
    const code = await codeFor(challengeOf(verifier), cookie);
    await post('/sign-out', {}, cookie);
    expect(await exchange(code, verifier)).toEqual(REFUSED);
    expect(db.session).toHaveLength(0);
  });

  it('refuses a code whose browser session has run out since', async () => {
    const { db, browser, codeFor, exchange } = setUp();
    const verifier = secretOf();
    const code = await codeFor(challengeOf(verifier), await browser());
    Object.assign(db.session[0], {
      expiresAt: systemClock.now().subtract(Duration.seconds(1)).toDate(),
    });
    expect(await exchange(code, verifier)).toEqual(REFUSED);
    expect(db.session).toHaveLength(1);
  });

  it('signs in nobody who was banned since', async () => {
    const { db, browser, codeFor, exchange } = setUp();
    const verifier = secretOf();
    const code = await codeFor(challengeOf(verifier), await browser());
    db.user[0].banned = true;
    const answer = await exchange(code, verifier);
    expect(answer).toMatchObject({ status: 403, body: { code: 'BANNED_USER' } });
    expect(db.session).toHaveLength(1);
  });

  it('gives no code to a browser that is signed out', async () => {
    const { db, post } = setUp();
    const answer = await post('/desktop-sign-in/code', { challenge: challengeOf(secretOf()) });
    expect(answer.status).toBe(401);
    expect(db.verification).toHaveLength(0);
  });

  // Breaks when an administrator can turn an hour as someone into a session with no end or mark.
  it('gives no code to an administrator acting as someone', async () => {
    const { db, post, browser } = setUp();
    const cookie = await browser();
    db.session[0].impersonatedBy = 'an-admin';
    const answer = await post(
      '/desktop-sign-in/code',
      { challenge: challengeOf(secretOf()) },
      cookie,
    );
    expect(answer).toMatchObject({
      status: 403,
      body: { code: 'DESKTOP_SIGN_IN_IMPERSONATING' },
    });
    expect(db.verification).toHaveLength(0);
  });

  it('refuses a challenge that is not a digest', async () => {
    const { db, post, browser } = setUp();
    const answer = await post('/desktop-sign-in/code', { challenge: 'short' }, await browser());
    expect(answer.status).toBe(400);
    expect(db.verification).toHaveLength(0);
  });

  it('keeps nothing the table’s reader could sign in with', async () => {
    const { db, browser, codeFor } = setUp();
    const code = await codeFor(challengeOf(secretOf()), await browser());
    expect(JSON.stringify(db.verification)).not.toContain(code);
    expect(JSON.stringify(db.verification)).not.toContain(db.session[0].token);
  });
});
