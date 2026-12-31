import type { OrganizationId } from '@oppenheimer/shared';
import type { WorkspaceLimits } from '../domain/automation-limits.policy';

export interface AutomationSettingsRepositoryPort {
  /** The workspace's row, or an empty set of overrides when it has none. */
  find(organizationId: OrganizationId): Promise<WorkspaceLimits>;
  /** `find` for many workspaces in one read; one with no row maps to the same empty set. */
  findMany(organizationIds: readonly OrganizationId[]): Promise<Map<string, WorkspaceLimits>>;
  /** Writes the limits named, `null` included; one left out keeps what the row holds. */
  upsert(organizationId: OrganizationId, limits: WorkspaceLimits): Promise<void>;
}
