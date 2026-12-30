import type { VoiceSettings, VoiceSettingsChange } from '@oppenheimer/shared';

export interface VoiceSettingsRepositoryPort {
  /** The workspace's choices, or every one automatic when it saved none. */
  find(organizationId: string): Promise<VoiceSettings>;
  /** Stores the choices sent, and leaves the others as they are. */
  put(organizationId: string, change: VoiceSettingsChange): Promise<void>;
}
