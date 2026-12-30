import type { CalendarAccount } from './calendar-provider.port';

/**
 * The account an ID token names: its `sub` and `email` claims. Read without
 * checking the signature, which is sound only because the token came straight
 * from Google's own token endpoint over TLS, in answer to our client's request
 * (OpenID Connect Core §3.1.3.7); never call this on a token a browser handed
 * us.
 */
export function accountOfIdToken(idToken: unknown): CalendarAccount | null {
  if (typeof idToken !== 'string') return null;
  const [, payload] = idToken.split('.');
  if (!payload) return null;
  try {
    const claims: unknown = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (typeof claims !== 'object' || claims === null) return null;
    const { sub, email } = claims as Record<string, unknown>;
    return typeof sub === 'string' && sub && typeof email === 'string' && email
      ? { subject: sub, email }
      : null;
  } catch {
    return null;
  }
}
