import { recordOf } from '@oppenheimer/shared/json';
import type { RecentFolder } from '../application/recent-folders.port';

/** The recent-folders aggregate's rows, as `WorkSessionRepository` reads them. */
export class HostFoldersMapper {
  /** One row of the recent-folders aggregate; the driver returns the `max` as a `Date`. */
  static recentFolderOf(row: unknown): RecentFolder {
    const record = recordOf(row);
    const at = record.lastUsedAt;
    return {
      path: String(record.path),
      lastUsedAt: at instanceof Date ? at : new Date(String(at)),
    };
  }
}
