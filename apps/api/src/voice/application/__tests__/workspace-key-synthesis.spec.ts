import { describe, expect, it } from 'vitest';
import type {
  TurnCredential,
  TurnCredentialsPort,
} from '../../../bots/application/turn-credentials.port';
import { expectVoiceError } from '../../__tests__/voice-errors.spec-support';
import { VoiceErrors } from '../../domain/voice.errors';
import type {
  ElevenlabsSpeechPort,
  OpenAiSpeechPort,
} from '../../infrastructure/workspace-speech.port';
import { ElevenlabsSynthesisResolver } from '../elevenlabs-synthesis.resolver';
import { OpenAiSynthesisResolver } from '../openai-synthesis.resolver';
import { VoiceSynthesisNotConfiguredError } from '../voice-errors.factory';

/**
 * A voice on a workspace's own OpenAI or ElevenLabs key speaks only with a model and
 * a voice; without either it refuses as `VOICE_008` before its gateway is asked. Who
 * picks the model and voice is `VoiceSynthesisResolver`'s spec; the HTTP is each
 * gateway's.
 */

const ACCESS: TurnCredential = { apiKey: 'sk-placeholder' };

function unexpected(name: string): () => never {
  return () => {
    throw new Error(`${name} was called, and this test did not expect it`);
  };
}

/** Synthesizing reads no credential: the grant comes in. */
const credentials = (): TurnCredentialsPort => ({
  forTurn: unexpected('TurnCredentialsPort.forTurn'),
  has: unexpected('TurnCredentialsPort.has'),
  spent: unexpected('TurnCredentialsPort.spent'),
  keyLeftAfter: unexpected('TurnCredentialsPort.keyLeftAfter'),
  worked: unexpected('TurnCredentialsPort.worked'),
});

const gateway = (): OpenAiSpeechPort & ElevenlabsSpeechPort => ({
  transcribe: unexpected('speech gateway transcribe'),
  synthesize: unexpected('speech gateway synthesize'),
});

describe.each([
  ['OpenAiSynthesisResolver', () => new OpenAiSynthesisResolver(credentials(), gateway())],
  ['ElevenlabsSynthesisResolver', () => new ElevenlabsSynthesisResolver(credentials(), gateway())],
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
