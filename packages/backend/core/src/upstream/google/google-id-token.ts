import { parsedRecordOf, textOf } from '@oppenheimer/shared/json';

/**
 * The account an ID token names: its `sub` and `email` claims. Read without
 * checking the signature, which is sound only because the token came straight
 * from Google's own token endpoint over TLS, in answer to our client's request
 * (OpenID Connect Core §3.1.3.7); never call this on a token a browser handed
 * us.
 */
export function accountOfIdToken(idToken: unknown): { subject: string; email: string } | null {
  const payload = textOf(idToken)?.split('.')[1];
  if (!payload) return null;
  const claims = parsedRecordOf(Buffer.from(payload, 'base64url').toString('utf8'));
  const subject = textOf(claims.sub);
  const email = textOf(claims.email);
  return subject && email ? { subject, email } : null;
}
