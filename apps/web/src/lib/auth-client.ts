import {
  consumeSessionPreload,
  sharedClientPlugins,
  toAuthSession,
  unwrap,
} from '@oppenheimer/auth/client';
import {
  type IAuthClient,
  type SocialAuthIntent,
  tabAccountId,
  tabStorage,
} from '@oppenheimer/frontend-core';
import { ACCOUNT_HEADER } from '@oppenheimer/shared';
import { createAuthClient } from 'better-auth/react';

const apiBaseUrl = import.meta.env.VITE_API_URL ?? '';

/**
 * Better Auth rejects a relative `baseURL` (`Invalid base URL`, a blank page),
 * so the same-origin default is resolved against the current origin; an
 * absolute `VITE_API_URL` still wins, since `new URL()` ignores the base then.
 */
const authBaseUrl = new URL(`${apiBaseUrl}/api/auth`, window.location.origin).toString();

/** The tab's account, which every request names (the API picks that account's session cookie). */
export function accountHeaders(): Record<string, string> {
  const account = tabAccountId();
  return account ? { [ACCOUNT_HEADER]: account } : {};
}

const authClient = createAuthClient({
  baseURL: authBaseUrl,
  // Better Auth's own calls (the session, linking, a password change) act as
  // the tab's account too. Sign-in, sign-up and sign-out ignore it on the API.
  fetchOptions: {
    onRequest: (context) => {
      for (const [name, value] of Object.entries(accountHeaders())) {
        context.headers.set(name, value);
      }
      return context;
    },
  },
  // The shared plugin set (additional user fields, admin, organizations) comes
  // from @oppenheimer/auth so the client types stay in lockstep with the server.
  plugins: [...sharedClientPlugins()],
});

/**
 * The address a provider sends a sign-in that succeeded back to, marked as one.
 * The desktop app's window goes there too once it is signed in.
 */
export function signedInReturn(address: string): string {
  const target = new URL(address);
  target.searchParams.set(SIGNED_IN_PARAM, '1');
  return target.toString();
}

/** The mark that address carries; `app.tsx` reads it once and drops it. */
export const SIGNED_IN_PARAM = 'signed-in';

/** The page the desktop app opens in the browser, which signs in there and hands the sign-in back. */
const DESKTOP_SIGN_IN_PATH = '/desktop-sign-in';

/** The tab's round trip to a provider for the desktop app, by the mark its return carries. */
const DESKTOP_RETURN_KEY = 'oppenheimer:desktop-sign-in.return';

/**
 * Where a provider sends the desktop app's sign-in back to: the page it began
 * on, with the app's request still in the address. The success return carries a
 * mark that this tab keeps, so that a link opened by some other program on the
 * computer never passes for a sign-in the person has just made.
 */
function desktopReturns(intent: SocialAuthIntent) {
  const failure = new URL(window.location.href);
  for (const name of ['error', 'error_description', 'returned']) failure.searchParams.delete(name);
  // On both: someone making an account who cancels is still making one.
  failure.searchParams.set('intent', intent);
  const mark = crypto.randomUUID();
  tabStorage.setItem(DESKTOP_RETURN_KEY, mark);
  const success = new URL(failure);
  success.searchParams.set('returned', mark);
  return { callbackURL: signedInReturn(success.href), errorCallbackURL: failure.href };
}

/** Whether `mark` is of the round trip this tab made and has not handed over yet. */
export function isDesktopReturn(mark: string): boolean {
  return tabStorage.getItem(DESKTOP_RETURN_KEY) === mark;
}

/** The round trip was handed over, which happens once. */
export function forgetDesktopReturn(): void {
  tabStorage.removeItem(DESKTOP_RETURN_KEY);
}

/**
 * Where a provider's sign-in lands in the console. Signing in returns to it;
 * signing *up* has a workspace to name first, the same first-run flow the email
 * form opens.
 */
export const socialLanding = (intent: SocialAuthIntent) =>
  intent === 'sign-up' ? '/onboarding/workspace' : '/';

export const webAuthClient: IAuthClient = {
  async signIn(email, password) {
    unwrap(await authClient.signIn.email({ email, password }));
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
  },

  async signInSocial(provider, intent = 'sign-in') {
    // Add another account (`?add=1`) keeps its mode through the round trip, so
    // a refusal comes back to its own screen rather than to the console.
    const adding = new URLSearchParams(window.location.search).has('add');
    const url = (path: string) => {
      const target = new URL(path, window.location.origin);
      if (adding && path !== '/') target.searchParams.set('add', '1');
      return target.toString();
    };

    // Redirects the browser to the provider and back, but only when the call
    // to start the round-trip succeeds: without `unwrap` a provider the API
    // rejected resolves as if it had worked and the screen has nothing to show.
    unwrap(
      await authClient.signIn.social({
        provider,
        ...(window.location.pathname === DESKTOP_SIGN_IN_PATH
          ? desktopReturns(intent)
          : {
              // The success return says so (`?signed-in=1`): the tab then takes the
              // account it signed in, even one that was already the device's default.
              callbackURL: signedInReturn(url(socialLanding(intent))),
              // A failed round-trip comes back here with `?error=<code>` appended, so
              // it has to land on the screen the person actually started from —
              // otherwise a rejected sign-up reports itself on the login screen,
              // which would then bounce them back to register in a loop.
              errorCallbackURL: url(intent === 'sign-up' ? '/register' : '/login'),
            }),
        // The API refuses a provider identity that has no account here
        // (`disableImplicitSignUp`), and this flag is the only thing that lifts
        // that refusal. Only the register screen and the desktop app's page set
        // it: pressing "Continue with Google" to *sign in* must not quietly
        // create an account.
        requestSignUp: intent === 'sign-up',
      }),
    );
  },

  async signOut() {
    // Unwrapped like every other call: a sign-out the server refused (or
    // never heard) must reject, or the screen navigates to /login while the
    // session is still live and is bounced straight back.
    unwrap(await authClient.signOut());
  },

  async forgotPassword(email) {
    unwrap(
      await authClient.requestPasswordReset({
        email,
        redirectTo: `${window.location.origin}/reset-password`,
      }),
    );
  },

  async resetPassword(token, newPassword) {
    unwrap(await authClient.resetPassword({ token, newPassword }));
  },

  async sendVerificationEmail(email) {
    unwrap(
      await authClient.sendVerificationEmail({
        email,
        // Following the link signs the browser in and lands back on the screen
        // that asked for it (an Add host step, a consent page), to try again.
        callbackURL: window.location.href,
      }),
    );
  },

  async getSession() {
    // `public/session-preload.js` starts this request from <head>, so on app
    // start the answer is usually already in hand. Only for a same-origin API:
    // with VITE_API_URL pointing elsewhere, the preload would have asked a
    // different backend than this client talks to.
    // The preload names no account, so it is the device's default: used only
    // when that is the tab's account.
    if (!apiBaseUrl) {
      const preloaded = await consumeSessionPreload();
      if (preloaded && preloaded.user.id === tabAccountId()) return preloaded;
    }

    return toAuthSession(await authClient.getSession());
  },

  async getAuthHeaders() {
    return accountHeaders();
  },
};
