import {
  crumbsOf,
  HOME,
  parentOf,
  parseFolderInput,
  shortenPath,
} from '@oppenheimer/shared/sessions';
import type { FolderEntry, FolderListing } from './folder-listing';

/**
 * What New session's folder picker shows for what has been typed and what
 * the host answered: the folder listed, the rows whose name holds what is
 * typed, why there are none, and the one folder **Use** would open — only a
 * folder the host said exists.
 */
export interface FolderView {
  /** The folder listed, as shown (`~/code`). */
  dir: string;
  /** Part of a name typed after it. */
  fragment: string;
  crumbs: { name: string; dir: string }[];
  /** Where the up row goes; null at the root. */
  up: string | null;
  rows: FolderEntry[];
  /** Why there are no rows: no such folder, no name holds what is typed, or none at all. */
  empty: 'missing' | 'filtered' | 'none' | null;
  /** The folder Use opens, absolute, and its branch when it is a repository; null while none exists. */
  target: { path: string; branch: string | null } | null;
  /** The recent folders belong at the start: home, nothing typed after it. */
  showRecent: boolean;
}

/** What was typed and what the host answered. */
interface FolderAnswer {
  fragment: string;
  listing: FolderListing | undefined;
  missing: boolean;
}

/** The folder Use opens: the one named after the last slash, or the one listed when nothing is. */
function targetOf({ fragment, listing, missing }: FolderAnswer): FolderView['target'] {
  if (missing || !listing) return null;
  const folder = fragment ? listing.entries.find((entry) => entry.name === fragment) : listing;
  return folder ? { path: folder.path, branch: folder.branch } : null;
}

/** Where the up row goes: the parent the host named, or the typed path's while it has not answered. */
function upOf({
  dir,
  home,
  listing,
  missing,
}: Omit<FolderAnswer, 'fragment'> & { dir: string; home: string | null }): string | null {
  if (!listing || missing) return parentOf(dir, home);
  return listing.parent ? shortenPath(listing.parent, home) : null;
}

/** Why a listing with no rows has none; null while the host has not answered. */
function emptyOf({ fragment, listing, missing }: FolderAnswer): FolderView['empty'] {
  if (missing) return 'missing';
  if (!listing) return null;
  return fragment ? 'filtered' : 'none';
}

export function folderView({
  input,
  home,
  listing,
  missing,
}: {
  input: string;
  home: string | null;
  /** The listing of the folder typed, once the host answered. */
  listing: FolderListing | undefined;
  /** The host said that folder does not exist, or is not a folder. */
  missing: boolean;
}): FolderView {
  const { dir, fragment } = parseFolderInput(input);
  const part = fragment.toLowerCase();
  const named = (missing ? [] : (listing?.entries ?? [])).filter((entry) =>
    entry.name.toLowerCase().includes(part),
  );
  // The names that start with what is typed first, each group in the host's order.
  const starts = (entry: FolderEntry) => entry.name.toLowerCase().startsWith(part);
  const rows = [...named.filter(starts), ...named.filter((entry) => !starts(entry))];

  return {
    dir,
    fragment,
    crumbs: crumbsOf(dir),
    up: upOf({ dir, home, listing, missing }),
    rows,
    empty: rows.length > 0 ? null : emptyOf({ fragment, listing, missing }),
    target: targetOf({ fragment, listing, missing }),
    showRecent: dir === HOME && !fragment,
  };
}
