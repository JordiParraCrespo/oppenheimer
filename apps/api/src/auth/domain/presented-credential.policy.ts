import type { IncomingHttpHeaders } from 'node:http';

const API_KEY_HEADER = 'x-api-key';

/** A credential as a request presents it, and the header that carried it. */
export interface PresentedCredential {
  secret: string;
  header: 'x-api-key' | 'authorization';
}

/**
 * The credential a request presents, as the API reads one everywhere: a
 * non-blank `x-api-key`, else the value of an `Authorization: Bearer`. Any
 * other `Authorization` (Basic, an empty bearer) presents nothing, and the
 * request is the session cookie's.
 */
export function presentedCredential(headers: IncomingHttpHeaders): PresentedCredential | null {
  const apiKeyHeader = headers[API_KEY_HEADER];
  const apiKey = Array.isArray(apiKeyHeader) ? apiKeyHeader[0] : apiKeyHeader;
  if (apiKey?.trim()) return { secret: apiKey.trim(), header: API_KEY_HEADER };

  const authorization = headers.authorization;
  if (!authorization) return null;

  const [scheme, ...rest] = authorization.split(' ');
  if (scheme.toLowerCase() !== 'bearer') return null;

  const value = rest.join(' ').trim();
  return value ? { secret: value, header: 'authorization' } : null;
}

/**
 * The part of a bearer that says which session it is. Better Auth takes one
 * session token bare, signed (`<token>.<signature>`) and percent-encoded, and
 * all of them are one credential. An OAuth access token has no dot and is
 * itself.
 */
export function bearerIdentity(secret: string): string {
  if (!secret.includes('.')) return secret;
  const [token] = percentDecoded(secret).split('.');
  return token || secret;
}

/** `value` percent-decoded, or as it is where it is not an encoding. */
export function percentDecoded(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * Whether a credential's owner may stand beside the account a request names.
 * A credential is one account already, so the name can only agree with it;
 * `actor` is `null` for a credential that acts for no user (a host) or one
 * that resolved to nobody, which agrees with no name.
 */
export function actorMatchesNamed(named: string, actor: string | null | undefined): boolean {
  return actor != null && actor === named;
}
