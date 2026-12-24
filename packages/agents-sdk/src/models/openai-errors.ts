import type { ModelErrorKind } from './model.errors.js';
import { KEY_REFUSED, TOO_LONG } from './model-stream.js';

/** An error as the OpenAI-family wires send it: OpenAI's, Gemini's and xAI's fields together. */
export type WireError = {
  code?: string | number | null;
  type?: string;
  status?: string;
  message?: string;
};

/**
 * An OpenAI-family error, whatever shape it came in: OpenAI's
 * `{error: {code, type, message}}`, Gemini's list of one with a numeric
 * `code` and a `status` word, xAI's `{code, error: "<message>"}`.
 */
export function errorOf(body: unknown): WireError | undefined {
  const value = (Array.isArray(body) ? body[0] : body) as
    | { error?: unknown; code?: unknown }
    | null
    | undefined;
  if (!value || typeof value !== 'object') return undefined;
  const { error } = value;
  if (typeof error === 'string') return { message: error, code: String(value.code ?? '') };
  if (error && typeof error === 'object') return error as WireError;
  return undefined;
}

/** OpenAI's error codes, and Gemini's status words, as the list's kinds. */
export function kindOfError(
  error: WireError | undefined,
): { kind: ModelErrorKind; outOfCredit?: boolean } | null {
  if (!error) return null;
  const code = String(error.code ?? error.type ?? '');
  const status = String(error.status ?? '');
  const message = String(error.message ?? '');
  if (code === 'insufficient_quota') return { kind: 'rate_limited', outOfCredit: true };
  if (code === 'rate_limit_exceeded' || code === 'rate_limit_error') {
    return { kind: 'rate_limited', outOfCredit: false };
  }
  // Gemini answers both a per-minute limit and an empty prepaid balance as
  // RESOURCE_EXHAUSTED: the words decide which (`OUT_OF_CREDIT`).
  if (status === 'RESOURCE_EXHAUSTED') return { kind: 'rate_limited' };
  if (code === 'context_length_exceeded' || TOO_LONG.test(message))
    return { kind: 'context_too_long' };
  if (
    code === 'invalid_api_key' ||
    code === 'authentication_error' ||
    status === 'UNAUTHENTICATED' ||
    status === 'PERMISSION_DENIED' ||
    KEY_REFUSED.test(message)
  ) {
    return { kind: 'auth' };
  }
  if (
    code === 'server_error' ||
    code === 'server_is_overloaded' ||
    code === 'overloaded_error' ||
    status === 'UNAVAILABLE' ||
    status === 'INTERNAL'
  ) {
    return { kind: 'overloaded' };
  }
  if (
    code === 'invalid_request_error' ||
    code === 'invalid_prompt' ||
    status === 'INVALID_ARGUMENT'
  ) {
    return { kind: 'bad_request' };
  }
  return null;
}
