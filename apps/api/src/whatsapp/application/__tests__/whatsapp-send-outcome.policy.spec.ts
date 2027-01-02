import { describe, expect, it } from 'vitest';
import { whatsappSentOrThrow } from '../whatsapp-send-outcome.policy';

/**
 * Which failed sends reach the error tracker. The codes a caller reads are
 * `whatsapp-handlers.spec.ts`'s.
 */
describe('whatsappSentOrThrow', () => {
  // Both are WHATSAPP_008: a slow host is its owner's to fix, a refusal may be ours.
  it('marks a send the host did not answer as not reported, and keeps a refused one', () => {
    expect(() => whatsappSentOrThrow({ kind: 'timed_out' })).toThrow(
      expect.objectContaining({ code: 'WHATSAPP_008', reported: false }),
    );
    expect(() => whatsappSentOrThrow({ kind: 'failed', code: 'X' })).toThrow(
      expect.objectContaining({ code: 'WHATSAPP_008', reported: true }),
    );
  });
});
