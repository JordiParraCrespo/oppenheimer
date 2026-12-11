// @vitest-environment node
/**
 * Which effect a bot's reaction plays when it lands: the four everyday
 * reactions each have their own, with or without the emoji's presentation
 * selector (a bot may send ❤️ or ❤), and any other emoji pops rather than
 * playing nothing.
 */
import { describe, expect, it } from 'vitest';
import { reactionEffect } from '@/features/bots/lib/reaction-effects';

describe('reactionEffect', () => {
  it('gives each everyday reaction its own effect', () => {
    expect(reactionEffect('👍')).toBe('thumbs');
    expect(reactionEffect('🎉')).toBe('confetti');
    expect(reactionEffect('😂')).toBe('laugh');
  });

  it('reads a heart with or without its presentation selector', () => {
    expect(reactionEffect('❤️')).toBe('heart');
    expect(reactionEffect('❤')).toBe('heart');
  });

  it('pops any other emoji', () => {
    expect(reactionEffect('🙏')).toBe('pop');
    expect(reactionEffect('👀')).toBe('pop');
  });
});
