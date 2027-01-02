import type { SdkResult } from '@oppenheimer/frontend-core';

/** Past this the caller's own failure is drawn, rather than a wait with no way out. */
const ANSWER_TIMEOUT_MS = 30_000;

/**
 * Posts to one of Better Auth's plugin endpoints, which are not on the generated
 * client. The answer is in the shape the generated SDK gives, and it never
 * throws: `unwrapBody` reads it as it reads every repository's.
 */
export async function postAuth(
  path: string,
  body: unknown,
  headers: Record<string, string> = {},
): Promise<SdkResult<unknown>> {
  try {
    const response = await fetch(`${import.meta.env.VITE_API_URL ?? ''}/api/auth${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      credentials: 'include',
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(ANSWER_TIMEOUT_MS),
    });
    const data: unknown = await response.json().catch(() => undefined);
    return response.ok ? { data, response } : { error: data ?? response.statusText, response };
  } catch (error) {
    return { error };
  }
}
