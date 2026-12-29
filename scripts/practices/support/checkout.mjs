/** The checkout as the practices see it: what is on the disk, and what this branch made of what main had. */
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync } from 'node:fs';
import { join } from 'node:path';
import { branchBase, LARGEST_ANSWER } from '../../../.agents/hooks/branch.mjs';
import { movesSince, PLAIN_DIFF } from '../../../.agents/hooks/change-since.mjs';
import { checkoutSince } from './checkout-since.mjs';
import { isSource } from './paths.mjs';

/**
 * Committed or not, a file counts as it is on the disk:
 *
 *  - `list(prefix)`: every file under a directory, but for a source that is a
 *    link, which is read where it leads;
 *  - `read(path)`: its text, or null for one that is not there;
 *  - `changed()`: the files this branch changed or added, and `removed()`, the
 *    ones it deleted or moved away;
 *  - `before(path)`: what one of those said where the branch left main, or null
 *    when it is new. A file that moved is not new: it said what it said there;
 *  - `treeBefore()`: the whole tree as it was there, with nothing changed in it,
 *    and `pathBefore(path)`, where a file of now was in it;
 *  - `moves`: where each file that moved is now, by the path it left;
 *  - `addedTo(path)`: the numbers of the lines this branch added to a file.
 */
export function checkoutTree(root) {
  // A route's file is called `[id].tsx`, which git would take for a pattern.
  const git = (...args) =>
    execFileSync('git', ['--literal-pathspecs', ...args], {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: LARGEST_ANSWER,
    });
  const base = branchBase(root);
  const since = checkoutSince(root, base);
  // Git still lists a file that is deleted and not staged.
  const isThere = (path) => existsSync(join(root, path));
  const isLink = (path) => lstatSync(join(root, path)).isSymbolicLink();
  const isRead = (path) => isThere(path) && !(isSource(path) && isLink(path));
  const all = since.list('').filter(isRead);
  const changed = since.changed().filter(isRead);
  const removed = since.changed().filter((path) => !isThere(path));
  const moves = removed.length > 0 ? movesSince(root, base) : new Map();
  const cameFrom = new Map([...moves].map(([from, to]) => [to, from]));
  const pathBefore = (path) => cameFrom.get(path) ?? path;

  function treeBefore() {
    const touched = new Set(since.changed());
    const kept = all.filter((path) => !touched.has(path));
    const had = [...touched].filter((path) => since.before(path) !== null);
    const paths = [...kept, ...had].sort();
    // What the branch left alone says on the disk what it said there.
    const read = (path) => (touched.has(path) ? since.before(path) : since.read(path));
    const then = {
      read,
      list: (prefix) => paths.filter((path) => path.startsWith(prefix)),
      changed: () => [],
      removed: () => [],
      before: read,
      treeBefore: () => then,
    };
    return then;
  }

  return {
    read: since.read,
    list: (prefix) => all.filter((path) => path.startsWith(prefix)),
    changed: () => changed,
    removed: () => removed,
    before: (path) => since.before(pathBefore(path)),
    treeBefore,
    pathBefore,
    moves,
    addedTo(path) {
      const names = [cameFrom.get(path), path].filter(Boolean);
      return linesAdded(git(...PLAIN_DIFF, base, '--', ...names));
    },
  };
}

function linesAdded(diff) {
  const added = new Set();
  for (const [, first, count = 1] of diff.matchAll(/^@@ -\S+ \+(\d+)(?:,(\d+))? @@/gm)) {
    for (let i = 0; i < Number(count); i += 1) added.add(Number(first) + i);
  }
  return added;
}
