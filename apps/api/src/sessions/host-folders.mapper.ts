import { posix } from 'node:path';
import type { HostFolderListing } from './application/hosts/host-folders.port';
import type { RecentFolder } from './database/work-session.repository.port';
import { HostFoldersResponseDto } from './dtos/host-folders.response.dto';

/** The folder picker's listing and the caller's recent folders, as the console reads them. */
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

  /**
   * The folder picker's answer: the runner's listing, each path joined on the
   * host's separator, and the caller's recent folders. Absent branches and
   * `truncated` are spelled out, so a client never tells "no" from "not said".
   */
  static toResponse(listing: HostFolderListing, recent: RecentFolder[]): HostFoldersResponseDto {
    const dto = new HostFoldersResponseDto();
    dto.path = listing.path;
    dto.parent = listing.parent;
    dto.home = listing.home;
    dto.branch = listing.branch ?? null;
    dto.entries = listing.entries.map((entry) => ({
      name: entry.name,
      path: posix.join(listing.path, entry.name),
      branch: entry.branch ?? null,
    }));
    dto.truncated = listing.truncated ?? false;
    dto.recent = recent.map((folder) => ({ path: folder.path, lastUsedAt: folder.lastUsedAt }));
    return dto;
  }
}
