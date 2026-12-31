import {
  POLISH_CHOICES,
  SYNTHESIS_PROVIDERS,
  VOICE_PROVIDERS,
  type VoiceSettings,
} from '@oppenheimer/shared';
import { oneOf } from '@oppenheimer/shared/json';
import type { VoiceSettingsOrmEntity } from './voice-settings.orm-entity';

/** A workspace's voice choices, from its row. */
export class VoiceSettingsMapper {
  /** The row's choices; no row, or a value the API no longer knows, is automatic. */
  static toSettings(record: VoiceSettingsOrmEntity | null): VoiceSettings {
    return {
      transcriptionProvider: oneOf(VOICE_PROVIDERS, record?.transcriptionProvider),
      transcriptionModel: record?.transcriptionModel ?? null,
      synthesisProvider: oneOf(SYNTHESIS_PROVIDERS, record?.synthesisProvider),
      synthesisModel: record?.synthesisModel ?? null,
      synthesisVoice: record?.synthesisVoice ?? null,
      polishProvider: oneOf(POLISH_CHOICES, record?.polishProvider),
      polishModel: record?.polishModel ?? null,
    };
  }
}
