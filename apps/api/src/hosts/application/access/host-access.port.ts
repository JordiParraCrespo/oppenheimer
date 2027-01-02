import type { AccessScope } from '@oppenheimer/backend-authz';
import type { HostId } from '@oppenheimer/shared';

/**
 * Whether a caller may put work on a host, and whether the host is still there to do it.
 *
 * `hostId` on a session has a plain foreign key, not a composite one the way a
 * project's does: a host has no workspace column, and a *grant* is a row rather
 * than a column. So whether the caller may use the host is guarded here, by
 * loading it through the own-or-grant-scoped repository and refusing on a miss.
 */
export interface HostAccessPort {
  /**
   * Throws the hosts module's not-found problem unless `hostId` names a host the
   * caller can reach and that is still paired. Reports an unreachable host and a
   * missing one identically, so ids stay unprobeable.
   */
  assertUsable(scope: AccessScope, hostId: HostId): Promise<UsableHost>;
  /**
   * Whether the host was removed: nothing it was asked will ever be answered.
   * False for one out of the caller's reach, which may well be there.
   */
  isRemoved(scope: AccessScope, hostId: HostId): Promise<boolean>;
}

/** What a caller that may use a host learns about it. */
export interface UsableHost {
  /**
   * The tool names the runner's last inventory probed, found or not; null until
   * it has reported one. A runner probes the command of every agent it can
   * launch, so this is also what that runner can start.
   */
  probedTools: readonly string[] | null;
}
