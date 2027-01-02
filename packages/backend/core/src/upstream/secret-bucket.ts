import { createHash } from 'node:crypto';

const DIGEST_CHARS = 16;

/**
 * The limiter's bucket for calls counted against a secret whose owner is not
 * known: a digest, never the secret, since a bucket's name is stored and
 * logged. Each secret is counted apart, so a refusal for rate pauses only the
 * one it was for. `kind` says what the secret is.
 */
export function secretBucket<Kind extends 'key' | 'token'>(
  kind: Kind,
  secret: string,
): `${Kind}:${string}` {
  return `${kind}:${createHash('sha256').update(secret).digest('hex').slice(0, DIGEST_CHARS)}`;
}
