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

/** A model error's kind, and whether a rate limit is an account out of credit. */
type NamedKind = { kind: ModelErrorKind; outOfCredit?: boolean };

const RATE_LIMIT: NamedKind = { kind: 'rate_limited', outOfCredit: false };

/**
 * What the codes OpenAI names a failure with mean, for every engine that calls
 * it. A code comes with an HTTP status, or ends a stream OpenAI had opened with a
 * 200, where nothing else says whose failure it was. `server_is_overloaded`,
 * `slow_down` and `cyber_policy` are what the Codex CLI reads off ChatGPT's
 * backend. Left out on purpose: `failed_to_download_image`, which may pass on a
 * retry, and `invalid_request_error`, so wide that the message or the status says
 * more (an engine that reads neither, in a stream, calls it unknown).
 * `data_residency_mismatch` and `vector_store_timeout`, about things the
 * bots do not use, are not mapped.
 */
const KIND_OF_CODE: ReadonlyMap<unknown, NamedKind> = new Map<unknown, NamedKind>([
  ['insufficient_quota', { kind: 'rate_limited', outOfCredit: true }],
  ['rate_limit_exceeded', RATE_LIMIT],
  ['rate_limit_error', RATE_LIMIT],
  ['slow_down', RATE_LIMIT],
  ['context_length_exceeded', { kind: 'context_too_long' }],
  ['invalid_api_key', { kind: 'auth' }],
  ['authentication_error', { kind: 'auth' }],
  ['server_error', { kind: 'overloaded' }],
  ['server_is_overloaded', { kind: 'overloaded' }],
  ['overloaded_error', { kind: 'overloaded' }],
  // The request itself is refused: its content is not allowed, or a picture in
  // it cannot be read. Sending it again fails the same way.
  ['invalid_prompt', { kind: 'bad_request' }],
  ['cyber_policy', { kind: 'bad_request' }],
  ['bio_policy', { kind: 'bad_request' }],
  ['misalignment_policy_violation', { kind: 'bad_request' }],
  ['image_content_policy_violation', { kind: 'bad_request' }],
  ['invalid_image', { kind: 'bad_request' }],
  ['invalid_image_format', { kind: 'bad_request' }],
  ['invalid_base64_image', { kind: 'bad_request' }],
  ['invalid_image_mode', { kind: 'bad_request' }],
  ['image_too_large', { kind: 'bad_request' }],
  ['image_too_small', { kind: 'bad_request' }],
  ['image_parse_error', { kind: 'bad_request' }],
  ['image_file_too_large', { kind: 'bad_request' }],
  ['unsupported_image_media_type', { kind: 'bad_request' }],
  ['empty_image_file', { kind: 'bad_request' }],
  ['invalid_image_url', { kind: 'bad_request' }],
  ['image_file_not_found', { kind: 'bad_request' }],
]);

/**
 * The kind an OpenAI error names itself with: its `code`, or its `type` when the
 * code is missing or not one we know. Null when neither is.
 */
export function namedKindOf(error: { code?: unknown; type?: unknown }): NamedKind | null {
  return KIND_OF_CODE.get(error.code) ?? KIND_OF_CODE.get(error.type) ?? null;
}

/**
 * OpenAI's error codes, and Gemini's status words, as the list's kinds. What an
 * error names itself with beats its words, which may speak of tokens or a context
 * in passing.
 */
export function kindOfError(error: WireError | undefined): NamedKind | null {
  if (!error) return null;
  const named = namedKindOf(error);
  if (named) return named;
  const code = String(error.code ?? error.type ?? '');
  const status = String(error.status ?? '');
  const message = String(error.message ?? '');
  // Gemini answers both a per-minute limit and an empty prepaid balance as
  // RESOURCE_EXHAUSTED: the words decide which (`OUT_OF_CREDIT`).
  if (status === 'RESOURCE_EXHAUSTED') return { kind: 'rate_limited' };
  if (TOO_LONG.test(message)) return { kind: 'context_too_long' };
  if (status === 'UNAUTHENTICATED' || status === 'PERMISSION_DENIED' || KEY_REFUSED.test(message)) {
    return { kind: 'auth' };
  }
  if (status === 'UNAVAILABLE' || status === 'INTERNAL') return { kind: 'overloaded' };
  if (code === 'invalid_request_error' || status === 'INVALID_ARGUMENT') {
    return { kind: 'bad_request' };
  }
  return null;
}
