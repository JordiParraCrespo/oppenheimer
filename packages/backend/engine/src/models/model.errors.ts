/**
 * Every way a model call fails, whatever the wire said:
 * - `rate_limited`: not now; `resetAt` says until when when the provider did.
 *   `outOfCredit` marks an account out of quota or credit, which waiting does
 *   not cure: the next key might.
 * - `overloaded`: the provider is busy or failed on its side.
 * - `context_too_long`: the request is past the model's window.
 * - `auth`: the key or sign-in is refused.
 * - `bad_request`: the provider refused the request itself (an unknown
 *   model, a field it does not take).
 * - `network`: no answer, or the stream ended before the model finished.
 */
export type ModelErrorKind =
  | 'rate_limited'
  | 'overloaded'
  | 'context_too_long'
  | 'auth'
  | 'bad_request'
  | 'network';

const RETRYABLE: ReadonlySet<ModelErrorKind> = new Set(['rate_limited', 'overloaded', 'network']);

/** The longest provider message kept: enough to read, never a whole page. */
const DETAIL_MAX = 300;

export class ModelError extends Error {
  override readonly name = 'ModelError';
  readonly kind: ModelErrorKind;
  readonly provider: string;
  /** The HTTP status, when there was one. */
  readonly status: number | null;
  readonly resetAt: Date | null;
  readonly outOfCredit: boolean;

  constructor(
    kind: ModelErrorKind,
    provider: string,
    message: string,
    details: { status?: number | null; resetAt?: Date | null; outOfCredit?: boolean } = {},
  ) {
    super(message);
    this.kind = kind;
    this.provider = provider;
    this.status = details.status ?? null;
    this.resetAt = details.resetAt ?? null;
    this.outOfCredit = details.outOfCredit ?? false;
  }

  /** Whether the same request may succeed later. An account out of credit does not, on that key. */
  get retryable(): boolean {
    return RETRYABLE.has(this.kind) && !this.outOfCredit;
  }
}

/** The provider's words, cut, on one line, with the key replaced wherever it was echoed. */
export function providerDetail(text: unknown, apiKey: string): string {
  let detail = String(text).replace(/\s+/g, ' ').trim();
  if (apiKey.length >= 8) detail = detail.split(apiKey).join('[redacted]');
  const points = Array.from(detail);
  return points.length > DETAIL_MAX ? `${points.slice(0, DETAIL_MAX).join('')}…` : detail;
}
