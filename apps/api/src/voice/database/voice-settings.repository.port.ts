import type { OrganizationId, VoiceSettings, VoiceSettingsChange } from '@oppenheimer/shared';

export interface VoiceSettingsRepositoryPort {
  /** The workspace's choices, or every one automatic when it saved none. */
  find(organizationId: OrganizationId): Promise<VoiceSettings>;
  /** Stores the choices sent, and leaves the others as they are. */
  put(organizationId: OrganizationId, change: VoiceSettingsChange): Promise<void>;
}
