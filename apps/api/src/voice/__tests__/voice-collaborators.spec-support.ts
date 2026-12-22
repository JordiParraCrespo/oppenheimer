import { ConfigService } from '@nestjs/config';
import { vi } from 'vitest';
import { fakeOf } from '../../__tests__/port-fake.spec-support';
import { turnCredentialsFake } from '../../bots/__tests__/bots-ports.spec-support';
import { PolishModelResolver } from '../application/polish-model.resolver';
import { VoicePolishResolver } from '../application/voice-polish.resolver';
import { polishLlmFake } from './voice-ports.spec-support';

/**
 * The voice module's own collaborators as typed fakes. Each is the real class
 * over throwing dependencies, with every public method replaced by the spec's
 * answer; a method no answer was given for throws (`port-fake.spec-support.ts`).
 */

export function voicePolishResolverFake(answers: Partial<VoicePolishResolver> = {}) {
  const fake = fakeOf<VoicePolishResolver>('VoicePolishResolver');
  return fake.track(
    Object.assign(new VoicePolishResolver(polishLlmFake(), new ConfigService({})), {
      polish: vi.fn(answers.polish ?? fake.unexpected('polish')),
    }),
  );
}

export function polishModelResolverFake(answers: Partial<PolishModelResolver> = {}) {
  const fake = fakeOf<PolishModelResolver>('PolishModelResolver');
  return fake.track(
    Object.assign(new PolishModelResolver(turnCredentialsFake()), {
      targetFor: vi.fn(answers.targetFor ?? fake.unexpected('targetFor')),
    }),
  );
}
