import type { RecentFolder } from '../application/recent-folders.port';

/** The recent-folders aggregate's rows, as `WorkSessionRepository` reads them. */
export class HostFoldersMapper {
  /** One row of the recent-folders aggregate; the driver returns the `max` as a `Date`. */
  static recentFolderOf(row: unknown): RecentFolder {
    const record = typeof row === 'object' && row !== null ? (row as Record<string, unknown>) : {};
    const at = record.lastUsedAt;
    return {
      path: String(record.path),
      lastUsedAt: at instanceof Date ? at : new Date(String(at)),
    };
  }
}
