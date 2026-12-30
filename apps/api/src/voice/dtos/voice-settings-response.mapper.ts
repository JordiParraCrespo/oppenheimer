import { BOT_PROVIDERS, type VoiceSettings, type VoiceSettingsDto } from '@oppenheimer/shared';
import type { Synthesizer } from '../application/synthesis/synthesis-provider.port';
import type { SpeechProvider } from '../application/transcription/speech-provider.port';

/** What the workspace can use now: the providers each registry has for it, and which bot providers it holds a credential for, in `BOT_PROVIDERS` order. */
export interface VoiceAvailability {
  hearing: readonly SpeechProvider[];
  speaking: readonly Synthesizer[];
  botCredentialsHeld: readonly boolean[];
}

/** A workspace's voice choices as the console reads them. */
export class VoiceSettingsResponseMapper {
  /** The choices, and what the workspace can choose from, as the console reads them. */
  static toResponse(settings: VoiceSettings, availability: VoiceAvailability): VoiceSettingsDto {
    return {
      ...settings,
      available: {
        transcription: availability.hearing.map((provider) => provider.id),
        synthesis: availability.speaking.map((provider) => provider.id),
        polish: BOT_PROVIDERS.filter((_, index) => availability.botCredentialsHeld[index]),
      },
    };
  }
}
