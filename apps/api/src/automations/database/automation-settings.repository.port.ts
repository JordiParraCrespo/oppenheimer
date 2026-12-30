import type { WorkspaceLimits } from '../domain/automation-limits.policy';

export interface AutomationSettingsRepositoryPort {
  /** The workspace's row, or an empty set of overrides when it has none. */
  find(organizationId: string): Promise<WorkspaceLimits>;
  /** `find` for many workspaces in one read; one with no row maps to the same empty set. */
  findMany(organizationIds: readonly string[]): Promise<Map<string, WorkspaceLimits>>;
  /** Writes the limits named, `null` included; one left out keeps what the row holds. */
  upsert(organizationId: string, limits: WorkspaceLimits): Promise<void>;
}
