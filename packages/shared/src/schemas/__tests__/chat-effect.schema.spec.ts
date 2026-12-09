/**
 * `chatEffectSequence`, the one reading of a `play_effects` call that the tool's
 * answer and the console's player share. What breaks this: a sequence that
 * plays an effect twice, grows past the list, reorders what was asked, or plays
 * a name the console cannot draw, so the model is told one show and the person
 * sees another.
 */
import { describe, expect, it } from 'vitest';
import {
  CHAT_EFFECT_SEQUENCE_MAX,
  CHAT_EFFECTS,
  chatEffectSequence,
} from '../chat-effect.schema.js';

describe('chatEffectSequence', () => {
  it('keeps the order asked, each effect once, and drops what the console cannot draw', () => {
    expect(chatEffectSequence(['snow', 'lasers', 'rain', 'snow', 42, 'bombs'])).toEqual([
      'snow',
      'rain',
      'bombs',
    ]);
  });

  it('plays every effect once at most, however long the list asked', () => {
    const asked = [...CHAT_EFFECTS, ...CHAT_EFFECTS];

    expect(chatEffectSequence(asked)).toEqual([...CHAT_EFFECTS]);
    expect(chatEffectSequence(asked)).toHaveLength(CHAT_EFFECT_SEQUENCE_MAX);
  });
});
