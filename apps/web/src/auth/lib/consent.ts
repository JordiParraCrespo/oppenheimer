import { AppError, unwrapBody } from '@oppenheimer/frontend-core';
import { searchText } from '@oppenheimer/frontend-web';
import type { PermissionGroup, Scope } from '@oppenheimer/shared';
import { z } from 'zod';
import { postAuth } from './post-auth';

/** What the authorization server hands the consent screen, in its own snake_case. */
export const consentSearchSchema = z.object({
  consent_code: searchText,
  client_id: searchText,
  scope: searchText,
});
export type ConsentSearch = z.infer<typeof consentSearchSchema>;

/**
 * Match the requested scope string against the catalog. Anything the catalog
 * does not describe is surfaced verbatim rather than dropped, so a client
 * asking for something unrecognised cannot slip it past the user.
 */
export function describeScopes(
  scope: string | undefined,
  groups: readonly PermissionGroup[],
): {
  scopes: { group: PermissionGroup; level: 'read' | 'write' }[];
  unknown: string[];
} {
  const requested = new Set(
    (scope ?? '')
      .split(/[\s,]+/)
      .map((value) => value.trim())
      .filter(Boolean),
  );

  const matched: { group: PermissionGroup; level: 'read' | 'write' }[] = [];
  for (const group of groups) {
    for (const level of ['read', 'write'] as const) {
      const value: Scope = group.levels[level].scope;
      if (requested.has(value)) {
        matched.push({ group, level });
        requested.delete(value);
      }
    }
  }

  return { scopes: matched, unknown: [...requested] };
}

/**
 * Client-side fallbacks for the consent call. `NO_REDIRECT` has its own
 * `errors.byCode` entry; `FAILED` reads as the screen's own fallback.
 */
const ConsentErrors = {
  FAILED: { code: 'CONSENT_CLIENT_001', message: 'The consent could not be recorded' },
  NO_REDIRECT: { code: 'CONSENT_CLIENT_002', message: 'The consent answer carried no redirect' },
} as const;

const consentAnswerSchema = z.object({ redirectURI: z.string() });

/**
 * Post the reader's answer and return where the OAuth client wants them next.
 *
 * The call is unwrapped by the same `unwrapBody` every repository uses, so its
 * failures are `AppError`s the screen resolves by code: never the
 * server's English `message`, never a `TypeError`'s "Failed to fetch". A
 * request that got no answer keeps no status, which is what lets the resolver
 * say "could not reach the server" for exactly that case.
 */
export async function submitConsent(accept: boolean, consentCode: string): Promise<string> {
  const result = await postAuth('/oauth2/consent', { accept, consent_code: consentCode });
  const answer = consentAnswerSchema.safeParse(await unwrapBody(result, ConsentErrors.FAILED));
  if (!answer.data?.redirectURI) {
    throw new AppError(ConsentErrors.NO_REDIRECT, { status: result.response?.status });
  }
  return answer.data.redirectURI;
}
