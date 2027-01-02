import { createHash } from 'node:crypto';
import { Duration } from '@oppenheimer/shared/time';

/** How long a code may take from the browser to the app beside it, which is one redirect. */
export const DESKTOP_CODE_LIFETIME = Duration.minutes(1);

/** Whether `verifier` is the secret that `challenge` was made from (PKCE's `S256`). */
export function answersChallenge(verifier: string, challenge: string): boolean {
  return createHash('sha256').update(verifier).digest('base64url') === challenge;
}

/**
 * Whether a session may sign the desktop app in. An administrator acting as
 * someone may not: that session ends within the hour and is marked as theirs,
 * and the one the app would get is neither.
 */
export function maySignDesktopIn(session: { impersonatedBy?: unknown }): boolean {
  return !session.impersonatedBy;
}
