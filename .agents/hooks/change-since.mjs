// What a checkout changes since a commit, committed or not. It is here and not in
// `scripts/practices/support/`, which builds on it, so that a hook can ask it too:
// a hook imports nothing from `scripts/`, since a checkout may be pruned of it.

import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync, statSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { LARGEST_ANSWER } from './branch.mjs';

const zeroSeparated = (answer) => answer.split('\0').filter(Boolean);

const gitIn = (root) => (args, options) =>
  // A route's file is called `[id].tsx`, which git would take for a pattern.
  execFileSync('git', ['--literal-pathspecs', ...args], {
    cwd: root,
    encoding: 'utf8',
    // Its complaint goes into the error, and never on the screen.
    stdio: ['pipe', 'pipe', 'pipe'],
    maxBuffer: LARGEST_ANSWER,
    ...options,
  });

/**
 * A diff as it is read here, whatever the owner of a machine likes to see: no
 * colour, no tool of their own, no name in quotes for its `ñ`, and no two hunks
 * made one with the lines between them.
 */
export const PLAIN_DIFF = [
  ...['-c', 'core.quotePath=false', 'diff', '-M', '--unified=0', '--inter-hunk-context=0'],
  ...['--no-color', '--no-ext-diff', '--no-textconv', '--src-prefix=a/', '--dst-prefix=b/'],
];

/** What git does not know yet and is told not to ignore; another repository ends in `/`. */
const UNKNOWN = ['ls-files', '--others', '--exclude-standard', '-z'];
/** Also outside the folders of a sparse checkout, which git by itself refuses or passes over. */
const ADD = ['add', '--sparse'];

/**
 * The files that the checkout at `root` changes since the commit `base`, the ones that git does not
 * know yet too. One that moved is named by the path it has now.
 */
export function pathsSince(root, base) {
  const git = gitIn(root);
  const known = zeroSeparated(git(['diff', '-M', '--name-only', '-z', base, '--']));
  return [...known, ...zeroSeparated(git(UNKNOWN))].sort();
}

/**
 * Where each file that moved is now, by the path it left, and by git's own
 * measure of what still counts as the same file. A copy is a new one. Git
 * compares only files it knows, so it is told of what a plain `mv` left.
 */
export function movesSince(root, base) {
  return withIndexCopied(root, (git) => {
    addUnknown(git, '--intent-to-add');
    return movesIn(git(['diff', '-M', '--diff-filter=R', '--name-status', '-z', base]));
  });
}

/** Answers what `use` does with a git that has a copy of the index, so that the author's stays as it is. */
function withIndexCopied(root, use) {
  const git = gitIn(root);
  const own = git(['rev-parse', '--path-format=absolute', '--git-path', 'index']).trim();
  const folder = mkdtempSync(join(tmpdir(), 'index-'));
  try {
    const index = join(folder, 'index');
    const second = Math.floor(statSync(own).mtimeMs / 1000);
    copyFileSync(own, index);
    // Were it younger than the author's, git would take a file that was edited in the second it was
    // staged in for the staged one.
    utimesSync(index, second, second);
    const env = { ...process.env, GIT_INDEX_FILE: index };
    return use((args, options) => git(args, { env, ...options }));
  } finally {
    rmSync(folder, { recursive: true });
  }
}

/** Adds each file git does not know yet. Another repository is left out: git refuses one with no commit. */
function addUnknown(git, ...options) {
  const unknown = zeroSeparated(git(UNKNOWN)).filter((path) => !path.endsWith('/'));
  if (unknown.length === 0) return;
  const named = ['--pathspec-from-file=-', '--pathspec-file-nul'];
  git([...ADD, ...options, ...named], { input: unknown.join('\0') });
}

/** `R097`, the path a file left and the one it has now, over and over. */
function movesIn(answer) {
  const parts = zeroSeparated(answer);
  const moves = new Map();
  for (let at = 0; at < parts.length; at += 3) moves.set(parts[at + 1], parts[at + 2]);
  return moves;
}
