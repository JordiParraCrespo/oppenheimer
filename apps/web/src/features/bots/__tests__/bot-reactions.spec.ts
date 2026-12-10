// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { drawsEnergySword } from '../lib/bot-reactions';

/**
 * A bot's ⚔️ is drawn as the energy sword whichever way the model spelled it.
 * What breaks this: a model that sends the bare U+2694 without the emoji
 * presentation selector, and the chat drawing the plain glyph.
 */
describe('drawsEnergySword', () => {
  it('takes ⚔️ with or without its presentation selector, and nothing else', () => {
    expect(drawsEnergySword('⚔️')).toBe(true);
    expect(drawsEnergySword('⚔')).toBe(true);
    expect(drawsEnergySword('🗡️')).toBe(false);
    expect(drawsEnergySword('👍')).toBe(false);
  });
});
