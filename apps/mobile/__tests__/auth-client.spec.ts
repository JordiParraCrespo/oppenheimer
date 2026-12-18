import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Signing out on the phone: a sign-out the server did not confirm leaves the
 * person signed in and says so, and one it confirmed leaves nothing behind.
 *
 * The regression: `signOut` resolved whatever Better Auth answered, so a 5xx
 * or no network showed the welcome screen while the session lived on. And the
 * Expo plugin empties its stored cookie before the request goes out, so after
 * a failure nothing on the phone could end that session, a retry included.
 *
 * The real Better Auth client and Expo plugin run here; only the native
 * modules (the secure store, react-native, expo-*) and the network are doubles.
 */

const secure = new Map<string, string>();

vi.mock('expo-secure-store', () => ({
  getItem: (key: string) => secure.get(key) ?? null,
  setItem: (key: string, value: string) => {
    secure.set(key, value);
  },
  deleteItemAsync: async (key: string) => {
    secure.delete(key);
  },
}));
vi.mock('react-native', () => ({
  Platform: { OS: 'ios' },
  AppState: { addEventListener: () => ({ remove: () => {} }), currentState: 'active' },
}));
vi.mock('expo-constants', () => ({ default: { expoConfig: { scheme: 'oppenheimer' } } }));
vi.mock('expo-linking', () => ({ createURL: (path: string) => `oppenheimer://${path}` }));

const COOKIE_KEY = 'oppenheimer_cookie';
const SESSION_KEY = 'oppenheimer_session_data';
const storedCookie = JSON.stringify({
  'better-auth.session_token': { value: 'token.signature', expires: null },
});

function signedIn() {
  secure.set(COOKIE_KEY, storedCookie);
  secure.set(SESSION_KEY, JSON.stringify({ session: { id: 's1' }, user: { id: 'u1' } }));
}

type Client = typeof import('../lib/auth-client')['mobileAuthClient'];

// One fake for the file: the Better Auth client keeps the `fetch` it was
// loaded with, so every describe drives the same one.
const fetchMock = vi.fn<typeof fetch>();

describe('mobileAuthClient.signOut', () => {
  let auth: Client;

  // Loading the real Better Auth client takes seconds on a loaded machine, so
  // it happens once, here, with room for that, and after `fetch` is the fake
  // one the client keeps hold of.
  beforeAll(async () => {
    vi.stubGlobal('fetch', fetchMock);
    auth = (await import('../lib/auth-client')).mobileAuthClient;
  }, 60_000);

  beforeEach(() => {
    secure.clear();
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('rejects when the server answers 5xx, and keeps the session to sign out with later', async () => {
    signedIn();
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ message: 'boom' }), {
        status: 503,
        headers: { 'content-type': 'application/json' },
      }),
    );

    await expect(auth.signOut()).rejects.toMatchObject({ status: 503 });

    expect(secure.get(COOKIE_KEY)).toBe(storedCookie);
    expect(await auth.getAuthHeaders()).toEqual({
      Cookie: expect.stringContaining('better-auth.session_token=token.signature'),
    });
  });

  it('rejects when the request never arrives, and keeps the session', async () => {
    signedIn();
    fetchMock.mockRejectedValue(new TypeError('Network request failed'));

    await expect(auth.signOut()).rejects.toThrow();

    expect(secure.get(COOKIE_KEY)).toBe(storedCookie);
  });

  it('sends the stored session with the request and forgets it once the server confirms', async () => {
    signedIn();
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    );

    await auth.signOut();

    const [, init] = fetchMock.mock.calls[0];
    expect(new Headers(init?.headers).get('cookie')).toContain(
      'better-auth.session_token=token.signature',
    );
    expect(secure.get(COOKIE_KEY) ?? '{}').toBe('{}');
    expect(await auth.getAuthHeaders()).toEqual({});
  });
});

/**
 * Several accounts on the phone: a sign-out reaches the one account it names,
 * with that account's cookie alone, and the rest stay signed in.
 *
 * The regression: one cookie jar for the phone, so signing out (or a sign-in
 * as another account) ended every account's session at once, or sent one
 * account's cookie on another's request.
 */
describe('several accounts on the phone', () => {
  let module: typeof import('../lib/auth-client');
  let accounts: typeof import('@oppenheimer/frontend-mobile/device-accounts')['deviceAccounts'];

  beforeAll(async () => {
    vi.stubGlobal('fetch', fetchMock);
    module = await import('../lib/auth-client');
    accounts = (await import('@oppenheimer/frontend-mobile/device-accounts')).deviceAccounts;
  }, 60_000);

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockImplementation(
      async () =>
        new Response(JSON.stringify({ success: true }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function add(token: string, userId: string) {
    expect(accounts.beginAdd()).toBe(true);
    accounts.storage.setItem(
      'oppenheimer_cookie',
      JSON.stringify({ 'better-auth.session_token': { value: `${token}.sig`, expires: null } }),
    );
    accounts.settle({ user: { id: userId, name: userId, email: `${userId}@example.com` } });
  }

  const cookieSent = (call: number) =>
    new Headers(fetchMock.mock.calls[call]?.[1]?.headers).get('cookie') ?? '';

  it('signs out the active account alone and hands the app to the other', async () => {
    add('token-a', 'user-a');
    add('token-b', 'user-b');

    await module.mobileAuthClient.signOut();

    expect(cookieSent(0)).toContain('token-b.sig');
    expect(cookieSent(0)).not.toContain('token-a');
    expect(accounts.snapshot().accounts.map((a) => a.userId)).toEqual(['user-a']);
    expect((await module.mobileAuthClient.getAuthHeaders()).Cookie).toContain('token-a.sig');
  });

  it('lists the phone’s accounts with the active one as the default', async () => {
    add('token-c', 'user-c');

    const rows = await module.mobileDeviceAccounts.list();

    expect(rows.map((row) => [row.userId, row.isDefault])).toEqual([
      ['user-a', false],
      ['user-c', true],
    ]);
    expect(rows.every((row) => !('token' in row))).toBe(true);
  });

  it('reads the session of a slot whose account had ended, so signing it in again revives it', async () => {
    accounts.settle(null);
    expect(accounts.snapshot().current?.expired).toBe(true);
    fetchMock.mockImplementation(
      async () =>
        new Response(
          JSON.stringify({
            session: { id: 's', activeOrganizationId: null },
            user: { id: 'user-c', name: 'user-c', email: 'user-c@example.com' },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
    );

    const rows = await module.mobileDeviceAccounts.list();

    expect(rows.find((row) => row.userId === 'user-c')).toMatchObject({
      isDefault: true,
      sessionExpired: false,
    });
  });

  it('fails, rather than answering nobody, when the session of an unnamed slot cannot be read', async () => {
    expect(accounts.beginAdd()).toBe(true);
    fetchMock.mockImplementationOnce(async () => {
      throw new TypeError('Network request failed');
    });
    await expect(module.mobileDeviceAccounts.list()).rejects.toThrow('Network request failed');

    fetchMock.mockImplementationOnce(
      async () =>
        new Response(JSON.stringify({ message: 'down' }), {
          status: 503,
          headers: { 'content-type': 'application/json' },
        }),
    );
    await expect(module.mobileDeviceAccounts.list()).rejects.toMatchObject({ status: 503 });
  });

  it('acts as nobody while an account is being added, without asking the API', async () => {
    fetchMock.mockImplementation(
      async () =>
        new Response('null', { status: 200, headers: { 'content-type': 'application/json' } }),
    );
    expect(accounts.beginAdd()).toBe(true);

    expect(await module.mobileDeviceAccounts.list()).toEqual([]);
    expect(accounts.snapshot().accounts.map((a) => a.userId)).toEqual(['user-a', 'user-c']);
  });

  it('follows the account the kernel acts as: its cookie, and its id beside it', async () => {
    const { activeAccountStore } = await import('@oppenheimer/frontend-core');

    activeAccountStore.setState({ accountId: 'user-a' });

    const headers = await module.mobileAuthClient.getAuthHeaders();
    expect(headers.Cookie).toContain('token-a.sig');
    expect(headers['X-Oppenheimer-Account']).toBe('user-a');
  });

  it('signs one account out with its own cookie, and the phone moves to the next', async () => {
    const rows = await module.mobileDeviceAccounts.signOut('user-a');

    expect(cookieSent(0)).toContain('token-a.sig');
    expect(cookieSent(0)).not.toContain('token-c');
    expect(rows.map((row) => [row.userId, row.isDefault])).toEqual([['user-c', true]]);
  });

  it('keeps every account when another refuses to sign out, the active one included', async () => {
    add('token-d', 'user-d');
    fetchMock.mockImplementationOnce(async () => {
      throw new TypeError('Network request failed');
    });

    await expect(module.mobileDeviceAccounts.signOutAll()).rejects.toThrow(
      'Network request failed',
    );

    expect(cookieSent(0)).toContain('token-c.sig');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(accounts.snapshot().accounts.map((a) => a.userId)).toEqual(['user-c', 'user-d']);
  });

  it('signs every account out, each with its own cookie, the active one last', async () => {
    await module.mobileDeviceAccounts.signOutAll();

    const sent = fetchMock.mock.calls.map((_, call) => cookieSent(call));
    expect(sent).toHaveLength(2);
    expect(sent[0]).toContain('token-c.sig');
    expect(sent[0]).not.toContain('token-d');
    expect(sent[1]).toContain('token-d.sig');
    expect(accounts.snapshot().accounts).toEqual([]);
    expect((await module.mobileAuthClient.getAuthHeaders()).Cookie).toBeUndefined();
  });
});

/**
 * Log out on the phone, through the kernel as the app does it: the account
 * the app acts as is signed out on the server with its own cookie, leaves the
 * phone, and the app moves to the next account still signed in.
 *
 * The regression: the kernel's account was never set on the phone, so Log
 * out answered "nobody" without a request, and the session lived on.
 */
describe('Log out through the kernel', () => {
  it('revokes the active account’s session, forgets it, and moves to the next', async () => {
    vi.stubGlobal('fetch', fetchMock);
    const { deviceAccounts } = await import('@oppenheimer/frontend-mobile/device-accounts');
    const { mobileAuthClient, mobileDeviceAccounts } = await import('../lib/auth-client');
    const { OppenheimerApp } = await import('@oppenheimer/frontend-core/di');
    const storage = {
      get: async () => null,
      set: async () => {},
      remove: async () => {},
      clear: async () => {},
    };
    const app = OppenheimerApp.create({
      apiBaseUrl: 'http://localhost:3001',
      storage,
      authClient: mobileAuthClient,
      deviceAccounts: mobileDeviceAccounts,
    });
    const signIn = (token: string, userId: string) => {
      expect(deviceAccounts.beginAdd()).toBe(true);
      deviceAccounts.storage.setItem(
        'oppenheimer_cookie',
        JSON.stringify({ 'better-auth.session_token': { value: `${token}.sig`, expires: null } }),
      );
      deviceAccounts.settle({ user: { id: userId, name: userId, email: `${userId}@x.test` } });
    };
    signIn('token-x', 'user-x');
    signIn('token-y', 'user-y');
    const users: Record<string, string> = { 'token-x': 'user-x', 'token-y': 'user-y' };
    fetchMock.mockReset();
    fetchMock.mockImplementation(async (input, init) => {
      const url = String(input instanceof Request ? input.url : input);
      const cookie = new Headers(init?.headers).get('cookie') ?? '';
      const token = Object.keys(users).find((each) => cookie.includes(each));
      const body = url.includes('/get-session')
        ? token
          ? {
              session: { id: token, expiresAt: '2099-01-01T00:00:00.000Z' },
              user: { id: users[token], name: users[token], email: `${users[token]}@x.test` },
            }
          : null
        : { success: true };
      return new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    expect(await app.auth.restoreSession()).toBe('user-y');
    const next = await app.auth.logout();

    const signOuts = fetchMock.mock.calls.filter(([input]) =>
      String(input instanceof Request ? input.url : input).includes('/sign-out'),
    );
    expect(signOuts).toHaveLength(1);
    const sent = new Headers(signOuts[0]?.[1]?.headers).get('cookie') ?? '';
    expect(sent).toContain('token-y.sig');
    expect(sent).not.toContain('token-x');
    expect(next?.userId).toBe('user-x');
    expect(app.activeAccount.store.getState().accountId).toBe('user-x');
    expect(deviceAccounts.snapshot().accounts.map((a) => a.userId)).toEqual(['user-x']);
    expect((await mobileAuthClient.getAuthHeaders()).Cookie).toContain('token-x.sig');
  });
});
