import { describe, expect, it } from 'vitest';
import { turnCredentialsFake } from '../../../bots/__tests__/bots-ports.spec-support';
import type { TurnCredential } from '../../../bots/application/model-access/turn-credentials.port';
import { expectVoiceError } from '../../__tests__/voice-errors.spec-support';
import { elevenlabsSpeechFake, openAiSpeechFake } from '../../__tests__/voice-ports.spec-support';
import { VoiceErrors } from '../../domain/voice.errors';
import { ElevenlabsSynthesisResolver } from '../synthesis/elevenlabs-synthesis.resolver';
import { OpenAiSynthesisResolver } from '../synthesis/openai-synthesis.resolver';
import { VoiceSynthesisNotConfiguredError } from '../voice-errors.factory';

/**
 * A voice on a workspace's own OpenAI or ElevenLabs key speaks only with a model and
 * a voice; without either it refuses as `VOICE_008` before its gateway is asked. Who
 * picks the model and voice is `VoiceSynthesisResolver`'s spec; the HTTP is each
 * gateway's.
 */

const ACCESS: TurnCredential = { apiKey: 'sk-placeholder' };

/** Synthesizing reads no credential: the grant comes in. */
const credentials = () => turnCredentialsFake();

describe.each([
  ['OpenAiSynthesisResolver', () => new OpenAiSynthesisResolver(credentials(), openAiSpeechFake())],
  [
    'ElevenlabsSynthesisResolver',
    () => new ElevenlabsSynthesisResolver(credentials(), elevenlabsSpeechFake()),
  ],
])('%s', (_name, voice) => {
  it.each([
    ['no model', { model: null, voice: 'alloy' }],
    ['no voice', { model: 'gpt-4o-mini-tts', voice: null }],
  ])('refuses %s with VOICE_008, asking its gateway nothing', (_case, choice) => {
    let error: unknown;
    try {
      void voice().synthesize('Hola', ACCESS, choice);
    } catch (thrown) {
      error = thrown;
    }

    expect(error).toMatchObject({ code: 'VOICE_008' });
    expectVoiceError(error, VoiceSynthesisNotConfiguredError, VoiceErrors.SYNTHESIS_NOT_CONFIGURED);
  });
});
