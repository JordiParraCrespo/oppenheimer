import { Inject, Injectable } from '@nestjs/common';
import type { OrganizationId } from '@oppenheimer/shared';
import type {
  TurnCredential,
  TurnCredentialsPort,
} from '../../../bots/application/model-access/turn-credentials.port';
import { TURN_CREDENTIALS } from '../../../bots/bots.di-tokens';
import type { OpenAiSpeechPort } from '../../infrastructure/workspace-speech.port';
import { OPENAI_SPEECH } from '../../voice.di-tokens';
import { VoiceSynthesisNotConfiguredError } from '../voice-errors.factory';
import type { SynthesisChoice, Synthesizer } from './synthesis-provider.port';

/** A workspace's OpenAI key as a voice: `gpt-4o-mini-tts` and its voices unless it chose others. */
@Injectable()
export class OpenAiSynthesisResolver implements Synthesizer<TurnCredential> {
  readonly id = 'openai' as const;

  constructor(
    @Inject(TURN_CREDENTIALS) private readonly credentials: TurnCredentialsPort,
    @Inject(OPENAI_SPEECH) private readonly gateway: OpenAiSpeechPort,
  ) {}

  availableFor(organizationId: OrganizationId): Promise<boolean> {
    return this.credentials.has(organizationId, 'openai');
  }

  grantFor(organizationId: OrganizationId, now: Date): Promise<TurnCredential> {
    return this.credentials.forTurn(organizationId, 'openai', now);
  }

  synthesize(text: string, access: TurnCredential, choice: SynthesisChoice): Promise<Buffer> {
    if (!choice.model || !choice.voice) throw new VoiceSynthesisNotConfiguredError();
    return this.gateway.synthesize(text, access.apiKey, {
      model: choice.model,
      voice: choice.voice,
    });
  }
}
