/** A folder named by an id: a session's worktree on its host, which says nothing to a reader. */
const ID_FOLDER = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** A path from inside the worktree it is in, when a folder on the way is one; else as it came. */
export function insideTree(path: string): string {
  const parts = path.split('/');
  const tree = parts.findIndex((part) => ID_FOLDER.test(part));
  return tree < 0 || tree === parts.length - 1 ? path : parts.slice(tree + 1).join('/');
}

/**
 * The paths a turn changed, as a reader places them. An agent names its
 * files by their whole path on the host: one in a worktree reads from the
 * worktree, and when all the rest are absolute they lose the start they
 * share but for its last folder. Relative paths stay as they are.
 */
export function shortPaths(paths: readonly string[]): string[] {
  const split = paths.map((path) => insideTree(path).split('/'));
  const [first] = split;
  if (!first || !split.every((parts) => parts[0] === '')) {
    return split.map((parts) => parts.join('/'));
  }
  let shared = 0;
  while (split.every((parts) => shared < parts.length - 1 && parts[shared] === first[shared])) {
    shared += 1;
  }
  // An absolute path starts with an empty part, which every one of them shares.
  const from = first[shared - 1] === '' ? shared : shared - 1;
  return split.map((parts) => parts.slice(from).join('/'));
}
