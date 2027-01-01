import { vi } from 'vitest';
import { fakeOf, type PortFake } from '../../__tests__/port-fake.spec-support';
import type { VoiceSettingsRepositoryPort } from '../database/voice-settings.repository.port';
import type { PolishLlmPort } from '../infrastructure/polish-llm.port';
import type { SpeechSynthesisPort } from '../infrastructure/speech-synthesis.port';
import type { ChatgptSpeechPort, KeyedSpeechPort } from '../infrastructure/speech-to-text.port';
import type { SpokenAudioPort } from '../infrastructure/spoken-audio.port';
import type {
  ElevenlabsSpeechPort,
  GroqSpeechPort,
  OpenAiSpeechPort,
} from '../infrastructure/workspace-speech.port';

/**
 * The voice module's ports as typed fakes: fresh per call, every method listed,
 * and a method no answer was given for throws (`port-fake.spec-support.ts`).
 */

export type PolishLlmFake = PortFake<PolishLlmPort>;

export function polishLlmFake(answers: Partial<PolishLlmPort> = {}): PolishLlmFake {
  const fake = fakeOf<PolishLlmPort>('PolishLlmPort');
  return fake.track({
    for: vi.fn(answers.for ?? fake.unexpected('for')),
  });
}

export type OpenAiSpeechFake = PortFake<OpenAiSpeechPort>;

export function openAiSpeechFake(answers: Partial<OpenAiSpeechPort> = {}): OpenAiSpeechFake {
  const fake = fakeOf<OpenAiSpeechPort>('OpenAiSpeechPort');
  return fake.track({
    transcribe: vi.fn(answers.transcribe ?? fake.unexpected('transcribe')),
    synthesize: vi.fn(answers.synthesize ?? fake.unexpected('synthesize')),
  });
}

export type ElevenlabsSpeechFake = PortFake<ElevenlabsSpeechPort>;

export function elevenlabsSpeechFake(
  answers: Partial<ElevenlabsSpeechPort> = {},
): ElevenlabsSpeechFake {
  const fake = fakeOf<ElevenlabsSpeechPort>('ElevenlabsSpeechPort');
  return fake.track({
    transcribe: vi.fn(answers.transcribe ?? fake.unexpected('transcribe')),
    synthesize: vi.fn(answers.synthesize ?? fake.unexpected('synthesize')),
  });
}

export type VoiceSettingsRepositoryFake = PortFake<VoiceSettingsRepositoryPort>;

export function voiceSettingsRepositoryFake(
  answers: Partial<VoiceSettingsRepositoryPort> = {},
): VoiceSettingsRepositoryFake {
  const fake = fakeOf<VoiceSettingsRepositoryPort>('VoiceSettingsRepositoryPort');
  return fake.track({
    find: vi.fn(answers.find ?? fake.unexpected('find')),
    put: vi.fn(answers.put ?? fake.unexpected('put')),
  });
}

export type SpeechSynthesisFake = PortFake<SpeechSynthesisPort>;

export function speechSynthesisFake(
  answers: Partial<SpeechSynthesisPort> = {},
): SpeechSynthesisFake {
  const fake = fakeOf<SpeechSynthesisPort>('SpeechSynthesisPort');
  return fake.track({
    isConfigured: vi.fn(answers.isConfigured ?? fake.unexpected('isConfigured')),
    synthesize: vi.fn(answers.synthesize ?? fake.unexpected('synthesize')),
  });
}

export type ChatgptSpeechFake = PortFake<ChatgptSpeechPort>;

export function chatgptSpeechFake(answers: Partial<ChatgptSpeechPort> = {}): ChatgptSpeechFake {
  const fake = fakeOf<ChatgptSpeechPort>('ChatgptSpeechPort');
  return fake.track({
    transcribe: vi.fn(answers.transcribe ?? fake.unexpected('transcribe')),
  });
}

export type KeyedSpeechFake = PortFake<KeyedSpeechPort>;

export function keyedSpeechFake(answers: Partial<KeyedSpeechPort> = {}): KeyedSpeechFake {
  const fake = fakeOf<KeyedSpeechPort>('KeyedSpeechPort');
  return fake.track({
    isConfigured: vi.fn(answers.isConfigured ?? fake.unexpected('isConfigured')),
    transcribe: vi.fn(answers.transcribe ?? fake.unexpected('transcribe')),
  });
}

export type SpokenAudioFake = PortFake<SpokenAudioPort>;

export function spokenAudioFake(answers: Partial<SpokenAudioPort> = {}): SpokenAudioFake {
  const fake = fakeOf<SpokenAudioPort>('SpokenAudioPort');
  return fake.track({
    peak: vi.fn(answers.peak ?? fake.unexpected('peak')),
  });
}

export type GroqSpeechFake = PortFake<GroqSpeechPort>;

export function groqSpeechFake(answers: Partial<GroqSpeechPort> = {}): GroqSpeechFake {
  const fake = fakeOf<GroqSpeechPort>('GroqSpeechPort');
  return fake.track({
    transcribe: vi.fn(answers.transcribe ?? fake.unexpected('transcribe')),
  });
}
