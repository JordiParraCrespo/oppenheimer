import { describe, expect, it } from 'vitest';
import { secretBucket } from '../secret-bucket';

describe('secretBucket', () => {
  // Regression: the key itself in a bucket's name, which Redis stores and a log prints.
  it('names a secret by its kind and a digest that does not show it', () => {
    const bucket = secretBucket('key', 'sk-live-abcdef');
    expect(bucket).toMatch(/^key:[0-9a-f]{16}$/);
    expect(bucket).toBe(secretBucket('key', 'sk-live-abcdef'));
  });

  // Regression: two workspaces' keys in one bucket, so one's refusal pauses the other.
  it('counts two secrets, and a key and a token, apart', () => {
    const buckets = [
      secretBucket('key', 'a'),
      secretBucket('key', 'b'),
      secretBucket('token', 'a'),
    ];
    expect(new Set(buckets).size).toBe(3);
  });
});
