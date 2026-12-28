// What git says of a branch, for the hooks and for the scripts that read the
// same one: its name, where it left main, and what a file of it says.

import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, lstatSync, readFileSync, readlinkSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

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

/** A remote that does not answer holds nobody up for longer. */
const FETCH_TIMEOUT_MS = 8_000;

/** Where git keeps a branch that it fetched. A clone that follows one branch would keep another nowhere. */
const KEPT_AT = '--refmap=+refs/heads/*:refs/remotes/origin/*';

/** Fetches a branch. When it is gone from the remote, or there is no network, what is here has to do. */
export function fetchBranch(root, branch) {
  const fetch = ['fetch', '--quiet', '--no-tags', KEPT_AT, 'origin', branch];
  spawnSync('git', fetch, { cwd: root, stdio: 'ignore', timeout: FETCH_TIMEOUT_MS });
}

/** Whether the remote has a branch. Undefined where it does not answer: it may well have it. */
export function remoteHas(root, branch) {
  const ask = ['ls-remote', '--exit-code', 'origin', `refs/heads/${branch}`];
  const { status } = spawnSync('git', ask, {
    cwd: root,
    stdio: 'ignore',
    timeout: FETCH_TIMEOUT_MS,
  });
  if (status === 0) return true;
  // With `--exit-code` it is what git answers for a branch that is not there.
  return status === 2 ? false : undefined;
}

/** How long a `main` that was fetched counts as the one of now. */
const FRESH_FOR_MS = 10 * 60 * 1000;

/**
 * A checkout's `origin/main` can be older than the `main` the branch was cut
 * from, and diffing against it counts main's own commits as the branch's. So
 * whoever asks what a branch changes fetches it first, at most every ten
 * minutes, or `now` right after a merge.
 */
export function refreshMain(root, { now = false } = {}) {
  const stamp = join(git(root, 'rev-parse', '--absolute-git-dir').trim(), 'visual-change-fetch');
  const isFresh = existsSync(stamp) && Date.now() - statSync(stamp).mtimeMs < FRESH_FOR_MS;
  if (isFresh && !now) return;
  fetchBranch(root, 'main');
  try {
    writeFileSync(stamp, '');
  } catch {}
}

/** The name of the branch that is checked out. It is empty where none is, as during a rebase. */
export const checkedOut = (root) => git(root, 'branch', '--show-current').trim();

/** The parents of the next commit: HEAD, and the other side of a merge that is not committed yet. */
export function parentsOfNext(root) {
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
