import { DEFAULT_VOICE_SETTINGS } from '@oppenheimer/shared/schemas/voice';
import type { TFunction } from 'i18next';
import { describe, expect, it } from 'vitest';
import {
  OWN_VOICE,
  synthesisVoiceSelect,
} from '../screens/model-providers-settings/voice-settings/lib/voice-options';

/**
 * The voice-notes row's voices. What breaks this: a cloned ElevenLabs voice
 * that is saved but missing from its own select, which then shows no voice,
 * or no way to give one.
 */
const t = ((key: string) => key) as unknown as TFunction;

describe('synthesisVoiceSelect', () => {
  it('lists a saved voice of the account’s own, and the way to give another', () => {
    const select = synthesisVoiceSelect(
      { ...DEFAULT_VOICE_SETTINGS, synthesisProvider: 'elevenlabs', synthesisVoice: 'cloned-1' },
      t,
    );
    expect(select.value).toBe('cloned-1');
    expect(select.options.slice(-2).map((option) => option.value)).toEqual(['cloned-1', OWN_VOICE]);
  });

  it('offers nothing while the provider is automatic', () => {
    expect(synthesisVoiceSelect(DEFAULT_VOICE_SETTINGS, t).options).toEqual([]);
  });
});
