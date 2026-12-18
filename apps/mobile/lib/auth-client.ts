import { expoClient } from '@better-auth/expo/client';
import { sharedClientPlugins, toAuthSession, unwrap } from '@oppenheimer/auth/client';
import {
  activeAccountStore,
  type DeviceAccountsSource,
  type IAuthClient,
  tabAccountId,
} from '@oppenheimer/frontend-core';
import { deviceAccounts } from '@oppenheimer/frontend-mobile/device-accounts';
import { ACCOUNT_HEADER, type DeviceAccount } from '@oppenheimer/shared';
import type { BetterAuthClientPlugin } from 'better-auth/client';
import { createAuthClient } from 'better-auth/react';

// Resolved once here and imported by `oppenheimer.ts`, so the auth client and
// the REST client can never default to two different hosts.
export const apiBaseUrl = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3001';

// The console on the web: Terms and Privacy live there, and a workspace's
// address is printed under its host.
export const webUrl = process.env.EXPO_PUBLIC_WEB_URL ?? 'http://localhost:3000';

// Must match the `scheme` in app.config.ts and MOBILE_SCHEME on the API so
// OAuth and password-reset deep links resolve back into the app.
const scheme = process.env.EXPO_PUBLIC_MOBILE_SCHEME ?? 'oppenheimer';

const storagePrefix = 'oppenheimer';

// The two keys the Expo plugin keeps the session under, and what it writes to
// them on a sign-out (@better-auth/expo 1.6.25, `clearSessionCache`). A cookie
// too long for one key is split across `<key>.0..N` under a marker in the base
// key; the sign-out rewrites only the base key, so the base key's old value is
// the whole of what has to come back.
const STORED_SESSION_KEYS = [`${storagePrefix}_cookie`, `${storagePrefix}_session_data`];
const CLEARED = '{}';

type SessionStorage = ReturnType<typeof deviceAccounts.storageFor>;

/**
 * A Better Auth client whose Expo plugin keeps its cookie jar and session
 * cache in `storage`: the active account's keys for the app's client, one
 * account's for signing that account out without making it active.
 */
function clientFor(storage: SessionStorage) {
  const expo = expoClient({ scheme, storagePrefix, storage });
  const client = createAuthClient({
    baseURL: `${apiBaseUrl}/api/auth`,
    plugins: [
      // @better-auth/expo declares `getActions` against @better-fetch's
      // `BetterFetch` while better-auth's plugin type expects its own
      // `CreateFetchOption` generics, so the plugin is not assignable even at
      // the same versions (1.6.25, @better-fetch/fetch 1.3.1). It is widened to
      // better-auth's plugin type, not erased, so the plugins after it keep
      // their inference; what that widening drops, the cast below puts back.
      expo as BetterAuthClientPlugin,
      // The shared plugin set (additional user fields, admin, organizations)
      // comes from @oppenheimer/auth so the client types stay in lockstep with
      // the server.
      ...sharedClientPlugins(),
    ],
  });
  return client as typeof client & ReturnType<typeof expo.getActions>;
}

// One session cookie per account in the secure store: the app's client reads
// and writes the active account's keys, so the active one is the only cookie
// any request carries.
export const authClient = clientFor(deviceAccounts.storage);

/**
 * Read the active account's session and record whose it is, so a sign-in, a
 * social round-trip or a sign-up names the slot it landed in. A failed read
 * records nothing: only a settled "no session" marks the account signed out.
 */
async function readSession() {
  const slot = deviceAccounts.snapshot().active;
  const result = await authClient.getSession();
  if (!result.error) deviceAccounts.settle(result.data ?? null, slot);
  return result;
}

export const mobileAuthClient: IAuthClient = {
  async signIn(email, password) {
    unwrap(await authClient.signIn.email({ email, password }));
    // The sign-in stands even if this read fails; the next restore settles it.
    await readSession().catch(() => undefined);
  },

  async signUp({ email, password, firstName, lastName }) {
    unwrap(
      await authClient.signUp.email({
        email,
        password,
        name: `${firstName} ${lastName}`.trim(),
        firstName,
        lastName,
      }),
    );
    await readSession().catch(() => undefined);
  },

  async signInSocial(provider, intent = 'sign-in') {
    // Opens an in-app browser and deep-links back via the app scheme.
    unwrap(
      await authClient.signIn.social({
        provider,
        callbackURL: `${scheme}://`,
        // Relative on purpose: the Expo client plugin turns a leading-slash
        // path into a deep link with `Linking.createURL`, which is what makes
        // it resolve in a dev client (`exp://…/--/login`) as well as a
        // standalone build.
        errorCallbackURL: intent === 'sign-up' ? '/register' : '/login',
        // The API refuses a provider identity that has no account here
        // (`disableImplicitSignUp`); only the Create account screen lifts it,
        // so signing in never silently creates an account.
        requestSignUp: intent === 'sign-up',
      }),
    );
  },

  async signOut() {
    // Signs the active account out, and only it: the phone sends that
    // account's cookie alone. Unwrapped like every other call, as on the web: a
    // sign-out the server refused (or never heard) rejects, and the account
    // sheet says so with the person still signed in. The Expo plugin empties
    // its stored cookie before the request is sent, so a failure would
    // otherwise leave the server's session alive with nothing on the phone
    // able to end it, a retry included. What it held is put back, unless
    // something has been stored since. A network failure throws rather than
    // answering `{ error }`. Once confirmed, the account leaves the phone and
    // the next one still signed in becomes active.
    const slot = deviceAccounts.snapshot().active;
    await signOutWith(() => authClient.signOut(), deviceAccounts.storage);
    deviceAccounts.forget(slot);
  },

  async forgotPassword(email) {
    unwrap(
      await authClient.requestPasswordReset({
        email,
        redirectTo: `${scheme}://reset-password`,
      }),
    );
  },

  async resetPassword(token, newPassword) {
    unwrap(await authClient.resetPassword({ token, newPassword }));
  },

  async sendVerificationEmail(email) {
    // The link deep-links back into the app, as a sign-in does.
    unwrap(await authClient.sendVerificationEmail({ email, callbackURL: `${scheme}://` }));
  },

  async getSession() {
    return toAuthSession(await readSession());
  },

  // Attach the Better Auth session cookie (stored in SecureStore) to the
  // generated REST client's requests.
  // with the account the app acts as named beside it, so a cookie and an
  // account that ever disagree are refused rather than served as either.
  async getAuthHeaders(): Promise<Record<string, string>> {
    const account = tabAccountId();
    return { ...sessionCookieHeaders(), ...(account ? { [ACCOUNT_HEADER]: account } : {}) };
  },
};

/** The Better Auth session cookie as a request header, for a client that cannot carry it itself. */
export function sessionCookieHeaders(): Record<string, string> {
  const cookie = authClient.getCookie();
  return cookie ? { Cookie: cookie } : {};
}

/** A Better Auth sign-out, whichever client (and so whichever account's keys) sends it. */
type SignOut = () => Promise<Parameters<typeof unwrap>[0]>;

async function signOutWith(signOut: SignOut, storage: SessionStorage): Promise<void> {
  const held = STORED_SESSION_KEYS.map((key) => [key, storage.getItem(key)] as const);
  const putBack = () => {
    for (const [key, value] of held) {
      if (value !== null && storage.getItem(key) === CLEARED) storage.setItem(key, value);
    }
  };
  let result: Awaited<ReturnType<SignOut>>;
  try {
    result = await signOut();
  } catch (error) {
    putBack();
    throw error;
  }
  if (result.error) putBack();
  unwrap(result);
}

function signOutSlot(slot: string): Promise<void> {
  const storage = deviceAccounts.storageFor(slot);
  const slotClient = clientFor(storage);
  return signOutWith(() => slotClient.signOut(), storage);
}

/** The phone's accounts as the kernel lists them, the active one the default. */
function rows(): DeviceAccount[] {
  const { accounts, active } = deviceAccounts.snapshot();
  return accounts.map((account) => ({
    userId: account.userId,
    name: account.name,
    email: account.email,
    image: account.image,
    workspace: null,
    isDefault: account.slot === active,
    sessionExpired: account.expired,
  }));
}

/**
 * The kernel's device accounts, from the phone's own store rather than the
 * API's façade, which reads a browser's cookie jar: the phone sends one
 * account's cookie at a time, so the façade would only ever see that one.
 *
 * While the active slot holds no live account (an account being added, or
 * one being signed in again), the phone acts as nobody and the list is empty:
 * the app shows the way in, and the welcome screen lists the accounts to go
 * back to. Each sign-out is made with that account's own cookie, through a
 * client bound to its keys; signing out the active one hands the phone to
 * the next account still signed in.
 */
export const mobileDeviceAccounts: DeviceAccountsSource = {
  async list() {
    // A slot with no live account may have just been signed in (a social
    // round-trip, an account signed in again, the account from before this
    // update): its session is read first. A read that fails rejects, so the
    // app offers to try again rather than showing nobody signed in; only an
    // answer of "no session" is nobody.
    const before = deviceAccounts.snapshot().current;
    if (!before || before.expired) {
      const result = await readSession();
      if (result.error) throw result.error;
    }
    const { current } = deviceAccounts.snapshot();
    return current && !current.expired ? rows() : [];
  },

  async signOut(accountId) {
    const account = deviceAccounts.snapshot().accounts.find((each) => each.userId === accountId);
    if (account) {
      if (!account.expired) await signOutSlot(account.slot);
      deviceAccounts.forget(account.slot);
    }
    return rows();
  },

  /**
   * The other accounts first; one that refuses stops it there, with the
   * active account still signed in and the failure thrown once the rest have
   * been tried. Then the active one.
   */
  async signOutAll() {
    let failure: unknown = null;
    const { accounts, active } = deviceAccounts.snapshot();
    for (const account of accounts.filter((each) => each.slot !== active)) {
      try {
        if (!account.expired) await signOutSlot(account.slot);
        deviceAccounts.forget(account.slot);
      } catch (error) {
        failure ??= error;
      }
    }
    if (failure) throw failure;
    const current = deviceAccounts.snapshot().current;
    if (current) {
      if (!current.expired) await signOutSlot(current.slot);
      deviceAccounts.forget(current.slot);
    }
  },
};

// The cookie follows the account the app acts as: a switch, a sign-out or a
// recovery moves the kernel's store, and the next request carries that
// account's cookie.
activeAccountStore.subscribe((state) => {
  if (state.accountId) deviceAccounts.switchToUser(state.accountId);
});
