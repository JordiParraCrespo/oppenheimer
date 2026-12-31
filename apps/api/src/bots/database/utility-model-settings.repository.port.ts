import type { OrganizationId, UtilityModelSettings } from '@oppenheimer/shared';

export interface UtilityModelSettingsRepositoryPort {
  /** The workspace's choice, or automatic when it saved none. */
  find(organizationId: OrganizationId): Promise<UtilityModelSettings>;
  /** Replaces the workspace's choice whole. */
  put(organizationId: OrganizationId, settings: UtilityModelSettings): Promise<void>;
}
