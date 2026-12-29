/** A checkout as it is and as it was at a commit, for the practices and for `stale-sentences.mjs`. */
import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LARGEST_ANSWER } from '../../../.agents/hooks/branch.mjs';
import { changeSince } from '../../../.agents/hooks/change-since.mjs';

const NEWLINE = 10;

/**
 * What is on the disk at `root`, and what was there at the commit `base`:
 *
 *  - `list(prefix)`: every file under a directory that git knows or would add;
 *  - `read(path)`: its text, or null for one that is gone or is a link;
 *  - `changed()`: the files that are new, edited or gone since `base`, one that
 *    moved by both its paths;
 *  - `before(path)`: what one of those said at `base`, or null when it is new.
 */
export function checkoutSince(root, base) {
  // `changeSince` names a file that moved by its new place, and what it said is at the old one.
  const gone = ['diff', '--name-only', '--no-renames', '--diff-filter=D', '-z', base, '--'];
  const changed = unique([...changeSince(root, base).paths, ...pathsOf(root, gone)]);
  const before = textsAt(root, base, changed);
  // A path in conflict is listed once for each side.
  const all = unique(
    pathsOf(root, ['ls-files', '--cached', '--others', '--exclude-standard', '-z']),
  );
  return {
    list: (prefix) => all.filter((path) => path.startsWith(prefix)),
    changed: () => changed,
    read: (path) => textAt(join(root, path)),
    before: (path) => before.get(path) ?? null,
  };
}

const unique = (paths) => [...new Set(paths)];

const pathsOf = (root, args) => git(root, args).toString().split('\0').filter(Boolean);

const git = (root, args, input) =>
  execFileSync('git', args, {
    cwd: root,
    input,
    maxBuffer: LARGEST_ANSWER,
    stdio: ['pipe', 'pipe', 'ignore'],
  });

/** The text of a file; null for one that is gone, and for a link, which says nothing of its own. */
function textAt(file) {
  const isFile = lstatSync(file, { throwIfNoEntry: false })?.isFile();
  return isFile ? readFileSync(file, 'utf8') : null;
}

/** What each path said at a commit, by path, asked of one git: a process for each takes seconds. */
function textsAt(root, commit, paths) {
  const answer = git(
    root,
    ['cat-file', '--batch'],
    paths.map((path) => `${commit}:${path}\n`).join(''),
  );
  const texts = new Map();
  let at = 0;
  for (const path of paths) {
    const endOfHeader = answer.indexOf(NEWLINE, at);
    // `<id> <type> <bytes>` over the object itself, or `<commit>:<path> missing` for a new file.
    const [, type, bytes] = / (\w+) (\d+)$/.exec(answer.toString('utf8', at, endOfHeader)) ?? [];
    at = endOfHeader + 1;
    if (type === undefined) continue;
    // A folder that is a file now answers with a `tree`: no text, and still in the way of the next.
    if (type === 'blob') texts.set(path, answer.toString('utf8', at, at + Number(bytes)));
    at += Number(bytes) + 1;
  }
  return texts;
}
