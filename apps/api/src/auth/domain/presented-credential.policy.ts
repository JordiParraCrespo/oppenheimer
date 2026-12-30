import type { IncomingHttpHeaders } from 'node:http';

const API_KEY_HEADER = 'x-api-key';

/**
 * The credential a request presents, as the API reads one everywhere: a
 * non-blank `x-api-key`, else the value of an `Authorization: Bearer`. Any
 * other `Authorization` (Basic, an empty bearer) presents nothing, and the
 * request is the session cookie's.
 */
export function presentedCredential(headers: IncomingHttpHeaders): string | null {
  const apiKeyHeader = headers[API_KEY_HEADER];
  const apiKey = Array.isArray(apiKeyHeader) ? apiKeyHeader[0] : apiKeyHeader;
  if (apiKey?.trim()) return apiKey.trim();

  const authorization = headers.authorization;
  if (!authorization) return null;

  const [scheme, ...rest] = authorization.split(' ');
  if (scheme.toLowerCase() !== 'bearer') return null;

  const value = rest.join(' ').trim();
  return value || null;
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
