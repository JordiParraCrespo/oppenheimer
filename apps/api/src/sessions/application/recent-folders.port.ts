import type { AccessScope } from '@oppenheimer/backend-authz';
import type { HostId, UserId } from '@oppenheimer/shared';

/** A folder a person ran sessions in on a host, and when they last started one there. */
export interface RecentFolder {
  path: string;
  lastUsedAt: Date;
}

/** What the folder picker of `modules/host-access` asks of the sessions' rows. */
export interface RecentFoldersPort {
  /**
   * The distinct folders of `userId`'s own folder sessions on `hostId` that the
   * caller can reach, last started first, at most `limit`
   * (`IDX_work_session_recent_folders`).
   */
  findRecentFolders(
    scope: AccessScope,
    hostId: HostId,
    userId: UserId,
    limit: number,
  ): Promise<RecentFolder[]>;
}
