import type { DeviceAccount } from '@oppenheimer/shared';

/**
 * The cookies a request reached the API with, as the browser sent them (before
 * account selection presented the acting account as the main cookie), and the
 * session it acts with.
 */
export interface DeviceCookieJar {
  cookieHeader: string | undefined;
  actingToken: string | null;
}

/** The accounts left on the device, and the `Set-Cookie` values that put it there. */
export interface DeviceAccountsAnswer {
  accounts: DeviceAccount[];
  setCookies: string[];
}

/** The accounts signed in on one device, through Better Auth's `multiSession` cookies. */
export interface DeviceAccountsPort {
  /**
   * Every account with a signed cookie on the device, the default first among
   * equals by when it was added. Adopts the default session when it has no
   * cookie of its own (one from before `multiSession`), drops the cookies of
   * sessions that no longer exist, and makes the next live account the default
   * when the default's session is gone.
   */
  list(jar: DeviceCookieJar): Promise<DeviceAccountsAnswer>;
  /**
   * Revoke the acting account's session and drop its cookie; when it was the
   * default, the next account becomes the default.
   */
  signOut(jar: DeviceCookieJar): Promise<DeviceAccountsAnswer>;
  /** Better Auth's sign-out, which `multiSession` extends to every account on the device. */
  signOutAll(jar: DeviceCookieJar): Promise<{ setCookies: string[] }>;
}
