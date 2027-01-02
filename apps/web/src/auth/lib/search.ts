import { SOCIAL_AUTH_INTENTS } from '@oppenheimer/frontend-core';
import { sanitizeRedirect, searchFlag, searchText } from '@oppenheimer/frontend-web';
import { desktopChallengeSchema } from '@oppenheimer/shared/schemas/desktop-sign-in';
import { z } from 'zod';

/**
 * Sign-in's search. `redirect` is where to go after, sanitised so an absolute
 * or protocol-relative value cannot send anyone off-site; `email` prefills the
 * form for a link that arrives with an address; `error` is the code Better
 * Auth appends when a social round trip fails and comes back here, or ours when
 * the desktop app's code was refused (`desktop_sign_in_failed`); `add` is
 * Add another account from the account menu, which a signed-in tab may open.
 */
export const loginSearchSchema = z.object({
  redirect: z.unknown().optional().transform(sanitizeRedirect),
  email: searchText,
  error: searchText,
  add: searchFlag,
});

/**
 * Sign-up's search: `error`, set two ways, both a redirect the app never saw —
 * sign-in forwards a `signup_disabled` here, and a failed social sign-up comes
 * straight back with its own code.
 */
export const registerSearchSchema = z.object({ error: searchText, add: searchFlag });

/** Forgot password's search: `add` keeps Add another account's way back to sign-in. */
export const forgotPasswordSearchSchema = z.object({ add: searchFlag });

/** The reset link's token, or the error Better Auth sends instead, and the address it was for. */
export const resetPasswordSearchSchema = z.object({
  token: searchText,
  error: searchText,
  email: searchText,
});

/** The screens of Add another account (`?add=1`), which a signed-in tab uses to sign one more in. */
const ADD_ACCOUNT_PATHS = ['/login', '/register', '/forgot-password'];

/**
 * What a signed-in tab may still open here: Add another account's sign-in,
 * sign-up and forgotten password, and a password reset link, which is for
 * whoever holds it whatever account the tab is on.
 */
export function passesSignedIn(location: { pathname: string; search: unknown }): boolean {
  const { add, token } = passingSearch.parse(location.search);
  if (location.pathname === '/reset-password') return token !== undefined;
  return ADD_ACCOUNT_PATHS.includes(location.pathname) && add === true;
}

/** What the guard reads of a raw address, by the rules the routes parse it with. */
const passingSearch = z
  .object({ add: searchFlag, token: searchText })
  .catch({ add: undefined, token: undefined });

/**
 * The search a link inside Add another account carries, so the next screen
 * stays in that mode: the one place the mode is written onto a link.
 */
export function addAccountSearch(adding: boolean): { add?: true } {
  return adding ? { add: true } : {};
}

/** What a provider button asks for, as an address carries it. */
export const socialIntentSchema = z.enum(SOCIAL_AUTH_INTENTS);

/**
 * The page the desktop app opens in the browser. `challenge`, `state` and
 * `port` are the app's request (`desktopRequestOf`), `intent` what its buttons
 * ask for; `returned` is the provider's success return, `error` its failure;
 * `sent` is where the app leaves the tab once it has the code.
 */
export const desktopSignInSearchSchema = z.object({
  challenge: desktopChallengeSchema.optional().catch(undefined),
  state: searchText,
  port: z.coerce.number().int().min(1024).max(65_535).optional().catch(undefined),
  returned: searchText,
  intent: socialIntentSchema.optional().catch(undefined),
  error: searchText,
  sent: searchFlag,
});
