/**
 * The start of a path in a session's checkout, as the runner lays its work
 * folder out: `…/sessions.noindex/<session>/<checkout>/`.
 */
const CHECKOUT = /^.*?\/sessions\.noindex\/[^/]+\/([^/]+)\/(?=.)/;

/** A path from inside its session's checkout, or as it came when it is in none. */
export function insideTree(path: string): string {
  return path.replace(CHECKOUT, '');
}

/**
 * The paths a turn changed, as a reader places them. An agent names its
 * files by their whole path on the host: one in the session's checkout reads
 * from there, with the checkout's name in front when the turn changed more
 * than one, and when all the rest are absolute they lose the start they
 * share but for its last folder. Relative paths stay as they are.
 */
export function shortPaths(paths: readonly string[]): string[] {
  const checkouts = new Set(paths.flatMap((path) => CHECKOUT.exec(path)?.[1] ?? []));
  const split = paths.map((path) =>
    (checkouts.size > 1 ? path.replace(CHECKOUT, '$1/') : insideTree(path)).split('/'),
  );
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
