import type { UtilityModelSettings } from '@oppenheimer/shared';

export interface UtilityModelSettingsRepositoryPort {
  /** The workspace's choice, or automatic when it saved none. */
  find(organizationId: string): Promise<UtilityModelSettings>;
  /** Replaces the workspace's choice whole. */
  put(organizationId: string, settings: UtilityModelSettings): Promise<void>;
}
