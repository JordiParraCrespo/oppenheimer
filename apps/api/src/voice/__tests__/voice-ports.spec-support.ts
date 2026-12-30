import { vi } from 'vitest';
import { fakeOf, type PortFake } from '../../__tests__/port-fake.spec-support';
import type { PolishLlmPort } from '../infrastructure/polish-llm.port';
import type {
  ElevenlabsSpeechPort,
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
