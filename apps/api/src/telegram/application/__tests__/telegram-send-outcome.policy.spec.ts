import { describe, expect, it } from 'vitest';
import { telegramSentOrThrow } from '../telegram-send-outcome.policy';

/**
 * Which failed sends reach the error tracker. The codes a caller reads are
 * `telegram-handlers.spec.ts`'s.
 */
describe('telegramSentOrThrow', () => {
  // Both are TELEGRAM_008: a slow host is its owner's to fix, a refusal may be ours.
  it('marks a send the host did not answer as not reported, and keeps a refused one', () => {
    expect(() => telegramSentOrThrow({ kind: 'timed_out' })).toThrow(
      expect.objectContaining({ code: 'TELEGRAM_008', reported: false }),
    );
    expect(() => telegramSentOrThrow({ kind: 'failed', code: 'X' })).toThrow(
      expect.objectContaining({ code: 'TELEGRAM_008', reported: true }),
    );
  });
});
