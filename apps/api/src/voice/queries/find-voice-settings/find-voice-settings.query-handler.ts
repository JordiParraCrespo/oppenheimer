import { Inject } from '@nestjs/common';
import { type IQueryHandler, QueryHandler } from '@nestjs/cqrs';
import { BOT_PROVIDERS, type VoiceSettingsDto } from '@oppenheimer/shared';
import type { TurnCredentialsPort } from '../../../bots/application/model-access/turn-credentials.port';
import { TURN_CREDENTIALS } from '../../../bots/bots.di-tokens';
import { SynthesisProviderRegistry } from '../../application/synthesis/synthesis-provider.registry';
import { SpeechProviderRegistry } from '../../application/transcription/speech-provider.registry';
import type { VoiceSettingsRepositoryPort } from '../../database/voice-settings.repository.port';
import { VoiceSettingsResponseMapper } from '../../dtos/voice-settings-response.mapper';
import { VOICE_SETTINGS_REPOSITORY } from '../../voice.di-tokens';
import { FindVoiceSettingsQuery } from './find-voice-settings.query';

/**
 * The workspace's voice choices, and what it can choose from now: the
 * registries' own answers for hearing and speaking, and the bot providers it
 * holds a credential for to tidy with. Rows and config only; no provider is
 * called.
 */
@QueryHandler(FindVoiceSettingsQuery)
export class FindVoiceSettingsQueryHandler
  implements IQueryHandler<FindVoiceSettingsQuery, VoiceSettingsDto>
{
  constructor(
    @Inject(VOICE_SETTINGS_REPOSITORY) private readonly settings: VoiceSettingsRepositoryPort,
    private readonly hearing: SpeechProviderRegistry,
    private readonly speaking: SynthesisProviderRegistry,
    @Inject(TURN_CREDENTIALS) private readonly credentials: TurnCredentialsPort,
  ) {}

  async execute({ organizationId }: FindVoiceSettingsQuery): Promise<VoiceSettingsDto> {
    const [settings, hearing, speaking, botCredentialsHeld] = await Promise.all([
      this.settings.find(organizationId),
      this.hearing.availableFor(organizationId),
      this.speaking.availableFor(organizationId),
      Promise.all(BOT_PROVIDERS.map((provider) => this.credentials.has(organizationId, provider))),
    ]);
    return VoiceSettingsResponseMapper.toResponse(settings, {
      hearing,
      speaking,
      botCredentialsHeld,
    });
  }
}
