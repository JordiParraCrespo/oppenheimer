import { posix } from 'node:path';
import type { RecentFolder } from '../../../application/recent-folders.port';
import type { HostFolderListing } from '../application/host-folders.port';
import { HostFoldersResponseDto } from './host-folders.response.dto';

/** The folder picker's listing and the caller's recent folders, as the console reads them. */
export class HostFoldersResponseMapper {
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
    dto.recent = recent.map((folder) => ({
      path: folder.path,
      lastUsedAt: folder.lastUsedAt.toISOString(),
    }));
    return dto;
  }
}
