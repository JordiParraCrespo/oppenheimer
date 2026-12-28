import { DEFAULT_VOICE_SETTINGS } from '@oppenheimer/shared/schemas/voice';
import { describe, expect, it } from 'vitest';
import { withSynthesisModel, withSynthesisProvider } from '../voice-settings';

/**
 * A model and a voice belong to their provider. What breaks this: a voice id
 * from one provider kept after switching to another, which the API refuses.
 */
describe('voice settings', () => {
  it('drops the model and voice when the voice-note provider changes', () => {
    const before = {
      ...DEFAULT_VOICE_SETTINGS,
      synthesisProvider: 'openai' as const,
      synthesisModel: 'tts-1',
      synthesisVoice: 'nova',
    };
    expect(withSynthesisProvider(before, 'elevenlabs')).toMatchObject({
      synthesisProvider: 'elevenlabs',
      synthesisModel: null,
      synthesisVoice: null,
    });
  });

  // What breaks this: Verse kept after moving to tts-1, which OpenAI refuses on every voice note.
  it('drops a voice the new model does not speak, and keeps one it does', () => {
    const verse = {
      ...DEFAULT_VOICE_SETTINGS,
      synthesisProvider: 'openai' as const,
      synthesisVoice: 'verse',
    };
    expect(withSynthesisModel(verse, 'tts-1').synthesisVoice).toBeNull();
    expect(withSynthesisModel({ ...verse, synthesisVoice: 'nova' }, 'tts-1').synthesisVoice).toBe(
      'nova',
    );
  });
});
