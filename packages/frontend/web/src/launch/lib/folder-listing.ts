/**
 * What the folder picker draws, as a host's runner answers it: the kit's own
 * shapes, so it names no product package (the product's `HostFolders` and
 * `HostFolderSearch` fit them as they are).
 */

/** One sub-directory of a listed folder; `branch` when it is a repository. */
export interface FolderEntry {
  name: string;
  /** Absolute, on the host. */
  path: string;
  branch: string | null;
}

/** One directory of a host, listed now. */
export interface FolderListing {
  path: string;
  /** Null at the root. */
  parent: string | null;
  /** The host's home, so a path under it reads `~/…`. */
  home: string;
  branch: string | null;
  entries: FolderEntry[];
  truncated: boolean;
  /** The reader's earlier folder sessions on this host, newest first. */
  recent: { path: string; lastUsedAt: Date }[];
}

/** The folders under the host's home whose name holds what was typed, best first. */
export interface FolderSearchResult {
  home: string;
  entries: { path: string; branch: string | null }[];
  truncated: boolean;
}
