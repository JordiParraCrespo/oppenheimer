// What git says of a branch, for the hooks and for the scripts that read the
// same one: where it left main, and what a file of it says.

import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync, readlinkSync } from 'node:fs';

/** Nothing says where the branch left main, as in a shallow clone. */
export class NoMainError extends Error {
  constructor() {
    super(
      'no main to compare against. In a shallow clone, fetch the rest of it: git fetch --unshallow origin main:refs/remotes/origin/main',
    );
  }
}

/** Of git's: the names alone of a branch that changes a few thousand files pass Node's own limit, 1 MB. */
export const LARGEST_ANSWER = 256 * 1024 * 1024;

/** What git prints in the checkout at `root`. It throws when git refuses. */
export function git(root, ...args) {
  return execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    // Its complaint goes into the error, and never on the screen.
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: LARGEST_ANSWER,
  });
}

/** The parents of the next commit: HEAD, and the other side of a merge that is not committed yet. */
function parentsOfNext(root) {
  try {
    return ['HEAD', git(root, 'rev-parse', '--verify', '--quiet', 'MERGE_HEAD').trim()];
  } catch {
    return ['HEAD'];
  }
}

/**
 * Where the branch left main. The local `main` answers only where there is no
 * `origin/main`: a commit made on it before the branch was cut is the branch's
 * own, and nobody has checked it. A merge that is not committed yet counts as
 * if it were.
 */
export function branchBase(root) {
  const parents = parentsOfNext(root);
  for (const ref of ['origin/main', 'main']) {
    try {
      return git(root, 'merge-base', ref, ...parents).trim();
    } catch {}
  }
  throw new NoMainError();
}

/**
 * What git keeps of a file: its text; of a link, where it leads, which may be
 * nowhere; nothing of a folder, which git lists when it is another repository.
 * Null for one that is not there.
 */
export function textOf(file) {
  const entry = entryAt(file);
  if (!entry) return null;
  if (entry.isSymbolicLink()) return readlinkSync(file);
  return entry.isFile() ? readFileSync(file, 'utf8') : '';
}

/** Null when nothing is there, also because its folder is a file now: `throwIfNoEntry` throws for that. */
function entryAt(file) {
  try {
    return lstatSync(file);
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
    throw error;
  }
}
