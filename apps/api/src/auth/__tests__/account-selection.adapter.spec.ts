/**
 * Account selection: which of the device's accounts a request acts as, and
 * that acting as one never moves the device's default. Real Node requests and
 * responses over a fake session store; `device-accounts.integration.spec.ts`
 * drives the same middleware in front of the real Better Auth.
 */
import { randomUUID } from 'node:crypto';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import type { AppError } from '@oppenheimer/backend-core';
import { newId } from '@oppenheimer/backend-ddd';
import type { UserId } from '@oppenheimer/shared';
import { testId } from '../../__tests__/ids.spec-support';
import type { AccountSelectingRequest } from '../domain/acting-account.types';
import { accountSelection } from '../infrastructure/account-selection.adapter';
import { multiCookieName, signCookieValue } from '../infrastructure/device-cookies.util';
import type { DeviceSessions } from '../infrastructure/device-sessions.adapter';

const SECRET = 'unit-test-secret';
const MAIN = 'better-auth.session_token';
const ALICE = newId<UserId>();
const BOB = newId<UserId>();
const ALICE_TOKEN = 'AliceToken0123456789abcdefABCDEF';
const BOB_TOKEN = 'BobToken0123456789abcdefABCDEFgh';

const owners = new Map([
  [ALICE_TOKEN, ALICE],
  [BOB_TOKEN, BOB],
]);

function sessions(overrides: Partial<DeviceSessions> = {}): DeviceSessions {
  return {
    cookie: { name: MAIN, secret: SECRET, attributes: { path: '/', httpOnly: true } },
    ownerOf: async (token) => owners.get(token) ?? null,
    bearerOwnerOf: async () => null,
    ...overrides,
  };
}

/** Alice is the device's default; Bob signed in after her, with a cookie of his own. */
const DEVICE_COOKIES = [
  'theme=dark',
  `${MAIN}=${signCookieValue(ALICE_TOKEN, SECRET)}`,
  `${multiCookieName(MAIN, ALICE_TOKEN)}=${signCookieValue(ALICE_TOKEN, SECRET)}`,
  `${multiCookieName(MAIN, BOB_TOKEN)}=${signCookieValue(BOB_TOKEN, SECRET)}`,
].join('; ');

type SelectedRequest = IncomingMessage & AccountSelectingRequest;

async function run(
  init: { url?: string; method?: string; headers?: Record<string, string> },
  store: DeviceSessions = sessions(),
  writeHead?: ServerResponse['writeHead'],
) {
  const request = new IncomingMessage(new Socket()) as SelectedRequest;
  request.url = init.url ?? '/api/v1/projects';
  request.method = init.method ?? 'GET';
  request.headers = { cookie: DEVICE_COOKIES, ...init.headers };
  const response = new ServerResponse(request);
  if (writeHead) response.writeHead = writeHead;
  const refused: AppError[] = [];
  const passed = await new Promise<boolean>((resolve, reject) => {
    accountSelection({
      sessions: async () => store,
      refuse: (_req, _res, error) => {
        refused.push(error);
        resolve(false);
      },
    })(request, response, (error) => (error ? reject(error) : resolve(true)));
  });
  return { request, response, passed, refused };
}

const named = (userId: UserId) => ({ 'x-oppenheimer-account': userId });

describe('account selection', () => {
  it('leaves a request that names no account to the main cookie, untouched', async () => {
    const { request, passed } = await run({});
    expect(passed).toBe(true);
    expect(request.actingAccount).toBeUndefined();
    expect(request.headers.cookie).toBe(DEVICE_COOKIES);
  });

  it('acts as the default account without rewriting anything', async () => {
    const { request, response, passed } = await run({ headers: named(ALICE) });
    expect(passed).toBe(true);
    expect(request.actingAccount).toEqual({ userId: ALICE, sessionToken: ALICE_TOKEN });
    expect(request.headers.cookie).toBe(DEVICE_COOKIES);
    response.setHeader('set-cookie', [`${MAIN}=${signCookieValue(ALICE_TOKEN, SECRET)}; Path=/`]);
    expect(response.getHeader('set-cookie')).toEqual([
      `${MAIN}=${signCookieValue(ALICE_TOKEN, SECRET)}; Path=/`,
    ]);
  });

  // Breaks when the header is honoured without presenting the account to
  // Better Auth: every guard would still read Alice from the main cookie.
  it('presents another account as the main cookie, keeping the other cookies', async () => {
    const { request, passed } = await run({ headers: named(BOB) });
    expect(passed).toBe(true);
    expect(request.actingAccount).toEqual({ userId: BOB, sessionToken: BOB_TOKEN });
    expect(Object.isFrozen(request.actingAccount)).toBe(true);
    const cookie = request.headers.cookie ?? '';
    expect(cookie).toContain(`${MAIN}=${signCookieValue(BOB_TOKEN, SECRET)}`);
    expect(cookie).not.toContain(`${MAIN}=${signCookieValue(ALICE_TOKEN, SECRET)}`);
    expect(cookie).toContain('theme=dark');
  });

  // Breaks when a rolling refresh under Bob's tab rewrites the main cookie,
  // which would make Bob the account every new tab opens as.
  it('moves a main-cookie Set-Cookie onto the acting account’s own cookie', async () => {
    const { response } = await run({ headers: named(BOB) });
    const refreshed = `${MAIN}=${signCookieValue(BOB_TOKEN, SECRET)}; Max-Age=604800; Path=/`;
    response.setHeader('set-cookie', [refreshed, 'theme=light; Path=/']);
    expect(response.getHeader('set-cookie')).toEqual([
      `${multiCookieName(MAIN, BOB_TOKEN)}=${signCookieValue(BOB_TOKEN, SECRET)}; Max-Age=604800; Path=/`,
      'theme=light; Path=/',
    ]);
  });

  it('puts a re-issued session under its new token, and an expiry on the acting account', async () => {
    const { response } = await run({ headers: named(BOB) });
    const next = 'BobNextToken0123456789abcdefABCD';
    response.setHeader('set-cookie', `${MAIN}=${signCookieValue(next, SECRET)}; Path=/`);
    expect(response.getHeader('set-cookie')).toBe(
      `${multiCookieName(MAIN, next)}=${signCookieValue(next, SECRET)}; Path=/`,
    );
    response.setHeader('set-cookie', `${MAIN}=; Max-Age=0; Path=/`);
    expect(response.getHeader('set-cookie')).toBe(
      `${multiCookieName(MAIN, BOB_TOKEN)}=; Max-Age=0; Path=/`,
    );
  });

  it('rewrites the cookies writeHead is handed as well', async () => {
    const written = vi.fn();
    const { response } = await run({ headers: named(BOB) }, sessions(), written);
    response.writeHead(200, {
      'set-cookie': [`${MAIN}=${signCookieValue(BOB_TOKEN, SECRET)}; Path=/`],
    });
    expect(written).toHaveBeenCalledWith(200, {
      'set-cookie': [
        `${multiCookieName(MAIN, BOB_TOKEN)}=${signCookieValue(BOB_TOKEN, SECRET)}; Path=/`,
      ],
    });
  });

  // Breaks when an unknown account falls back to the default: a stale tab
  // would act as whoever the main cookie is.
  it('refuses an account with no session on the device with AUTH_003', async () => {
    const { request, passed, refused } = await run({ headers: named(newId()) });
    expect(passed).toBe(false);
    expect(refused[0]).toMatchObject({ code: 'AUTH_003' });
    expect(request.actingAccount).toBeUndefined();
    expect(request.headers.cookie).toBe(DEVICE_COOKIES);
  });

  it('refuses an account whose session expired or was revoked with AUTH_003', async () => {
    const store = sessions({
      ownerOf: async (token) => (token === BOB_TOKEN ? null : (owners.get(token) ?? null)),
    });
    const { refused } = await run({ headers: named(BOB) }, store);
    expect(refused[0]).toMatchObject({ code: 'AUTH_003' });
  });

  it('refuses a cookie whose signature does not verify, whoever its token names', async () => {
    const forged = [
      `${MAIN}=${signCookieValue(ALICE_TOKEN, SECRET)}`,
      `${multiCookieName(MAIN, BOB_TOKEN)}=${signCookieValue(BOB_TOKEN, 'another-secret')}`,
    ].join('; ');
    const { refused } = await run({ headers: { ...named(BOB), cookie: forged } });
    expect(refused[0]).toMatchObject({ code: 'AUTH_003' });
  });

  it('refuses a malformed account with AUTH_004 before reading any session', async () => {
    const ownerOf = vi.fn(async () => null);
    const { refused } = await run({ headers: named(testId('not-a-user')) }, sessions({ ownerOf }));
    expect(refused[0]).toMatchObject({ code: 'AUTH_004' });
    expect(ownerOf).not.toHaveBeenCalled();
  });

  it('acts as the account a stream names in its query', async () => {
    const { request } = await run({ url: `/api/v1/events?account=${BOB}` });
    expect(request.actingAccount?.userId).toBe(BOB);
    const bot = await run({ url: `/api/v1/bots/${randomUUID()}/stream?account=${BOB}` });
    expect(bot.request.actingAccount?.userId).toBe(BOB);
  });

  // Breaks when the query is read on any route: a pasted link could then pick
  // the account it acts as.
  it('ignores the query anywhere but a GET stream', async () => {
    const { request } = await run({ url: `/api/v1/projects?account=${BOB}` });
    expect(request.actingAccount).toBeUndefined();
    const post = await run({ url: `/api/v1/events?account=${BOB}`, method: 'POST' });
    expect(post.request.actingAccount).toBeUndefined();
  });

  it('refuses a stream whose query and header disagree with AUTH_004', async () => {
    const { refused } = await run({ url: `/api/v1/events?account=${BOB}`, headers: named(ALICE) });
    expect(refused[0]).toMatchObject({ code: 'AUTH_004' });
  });

  it('leaves a bearer credential’s account to the credential’s resolution', async () => {
    const { request, passed } = await run({
      headers: { ...named(BOB), authorization: 'Bearer opp_token' },
    });
    expect(passed).toBe(true);
    expect(request.requestedAccount).toBe(BOB);
    expect(request.actingAccount).toBeUndefined();
    expect(request.headers.cookie).toBe(DEVICE_COOKIES);
  });

  // Breaks when an Authorization the resolver ignores (Basic) skips selection:
  // the guard would then read the default from the cookie.
  it('selects from the cookies when the Authorization is not a bearer', async () => {
    const { request, refused } = await run({
      headers: { ...named(newId()), authorization: 'Basic dXNlcjpwYXNz' },
    });
    expect(refused[0]).toMatchObject({ code: 'AUTH_003' });
    expect(request.requestedAccount).toBeUndefined();
  });

  it('refuses a bearer for someone else on Better Auth’s own routes with AUTH_005', async () => {
    const store = sessions({ bearerOwnerOf: async () => ALICE });
    const { refused } = await run(
      { url: '/api/auth/get-session', headers: { ...named(BOB), authorization: 'Bearer x' } },
      store,
    );
    expect(refused[0]).toMatchObject({ code: 'AUTH_005' });
    const agreed = await run(
      { url: '/api/auth/get-session', headers: { ...named(ALICE), authorization: 'Bearer x' } },
      store,
    );
    expect(agreed.passed).toBe(true);
  });

  it('ignores the header on the listing of the device’s accounts', async () => {
    const { request, passed } = await run({
      url: '/api/v1/auth/device-accounts',
      headers: named(newId()),
    });
    expect(passed).toBe(true);
    expect(request.actingAccount).toBeUndefined();
  });

  // A sign-in while a tab acts as Bob must become the device's default: that
  // is what adding an account is.
  it.each(['/api/auth/sign-in/email', '/api/auth/desktop-sign-in/exchange'])(
    'ignores the header on a route that makes a session: %s',
    async (url) => {
      const { request, passed, response } = await run({
        url,
        method: 'POST',
        headers: named(BOB),
      });
      expect(passed).toBe(true);
      expect(request.actingAccount).toBeUndefined();
      response.setHeader('set-cookie', `${MAIN}=new; Path=/`);
      expect(response.getHeader('set-cookie')).toBe(`${MAIN}=new; Path=/`);
    },
  );
});
