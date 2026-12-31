// What a checkout changes since a commit, committed or not. The verification
// guard reads it (`verification.mjs`), and so do the scripts that review the
// same change: two ways of reading it would disagree about what was changed.

import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  lstatSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { branchBase, LARGEST_ANSWER, textOf } from './branch.mjs';
import { isLedgerOrBudget } from './file-kinds.mjs';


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
 * The change of the checkout at `root` since `base`, a commit or a tree:
 *
 * - `paths`: every file in it, one that moved by the path it has now;
 * - `untracked`: the ones among them that git does not know yet;
 * - `added(path)`: the lines a file gains;
 * - `removed(path)`: the ones that git knew of it and that are gone;
 * - `isLoosened(path)`: whether it is a ledger or a budget that lets more
 *   through than it did.
 *
 * With `now`, the tree `treeOf` has just made of the checkout, the change is up
 * to that tree. It holds the new files too, so none is `untracked`.
 */
export function changeSince(root, base, now) {
  const git = gitIn(root);
  const compared = now ? [base, now] : [base];
  const untracked = now ? [] : zeroSeparated(git(UNKNOWN));
  const known = zeroSeparated(git(['diff', '-M', '--name-only', '-z', ...compared, '--']));
  const paths = [...known, ...untracked].sort();
  const lines = linesIn(git([...PLAIN_DIFF, ...compared, '--']));
  const unknown = new Map();
  const added = (path) => {
    if (!untracked.includes(path)) return lines.get(path)?.added ?? [];
    if (!unknown.has(path)) unknown.set(path, linesOf(root, path));
    return unknown.get(path);
  };
  const removed = (path) => lines.get(path)?.removed ?? [];
  let moves;
  const isLoosened = (path) => {
    if (!isLedgerOrBudget(path)) return false;
    moves ??= movesSince(root, base);
    return letsMoreThrough(root, { base, moves }, path);
  };
  return { paths, untracked, added, removed, isLoosened };
}

/** The lines of a file; none for a link, which may lead to a directory. */
function linesOf(root, path) {
  const file = join(root, path);
  if (!lstatSync(file).isFile()) return [];
  const lines = readFileSync(file, 'utf8').split('\n');
  if (lines.at(-1) === '') lines.pop();
  return lines;
}

/**
 * Above a file's lines, the name that it had and then the one that it has, where there is one. Git
 * ends a name that holds a space with a tab, and writes `a"b` as `"a\"b"`.
 */
const HEADER = /^(?:---|\+\+\+) ("?)[ab]\/(.*?)\1\t?$/;

/** The lines a diff without context adds and removes, by file: a deleted one by its old name. */
function linesIn(diff) {
  const files = new Map();
  let file;
  // The hunk's lines still to come: an added `++ b/x` looks like the next file's header.
  let left = 0;
  for (const line of diff.split('\n')) {
    if (left > 0) {
      if (line.startsWith('+')) file.added.push(line.slice(1));
      if (line.startsWith('-')) file.removed.push(line.slice(1));
      if (line !== '\\ No newline at end of file') left -= 1;
    } else if (line.startsWith('@@ ')) {
      const [, removed = 1, added = 1] = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/.exec(line);
      left = Number(removed) + Number(added);
    } else if (HEADER.test(line)) {
      const [, quote, name] = HEADER.exec(line);
      file = { added: [], removed: [] };
      files.set(quote ? name.replace(/\\(["\\])/g, '$1') : name, file);
    }
  }
  return files;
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

/**
 * The id of a git tree of the checkout as it is on the disk: what is committed,
 * staged, edited and new, without what is ignored or is another repository.
 */
export function treeOf(root) {
  return withIndexCopied(root, (git) => {
    git([...ADD, '--update']);
    addUnknown(git);
    return git(['write-tree']).trim();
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

/** The path each file that moved had, by the one it has now. */
const pathsLeft = (moves) => new Map([...moves].map(([from, to]) => [to, from]));

/** The first of the marks that git writes around two sides that do not fit together. */
const IN_CONFLICT = /^<{7} /m;

/**
 * Whether the ledger or the budget at `path` lets more through than it did. A
 * tool only lowers one, and writes the first ledger of a practice that is new,
 * so more was somebody's decision. In a ledger `scripts/checks/repo/practices.mjs` does not take
 * it, unless the branch changes the practice. In a budget nothing else sees it.
 */
function letsMoreThrough(root, { base, moves }, path) {
  const left = pathsLeft(moves);
  const before = (now, commit = base) => textAt(root, commit, left.get(now) ?? now);
  const [, practice] = /^(.+)\.ledger\.json$/.exec(path) ?? [];
  if (practice && before(`${practice}.mjs`) === null) return false;
  const text = before(path);
  // A tool may have merged this copy by itself. What did not fit there is held against `main`.
  const was = IN_CONFLICT.test(text ?? '') ? before(path, branchBase(root)) : text;
  try {
    return allowsMore(was, textOf(join(root, path)), moves);
  } catch (error) {
    throw new Error(`\`${path}\` cannot be read: ${error.message}`);
  }
}

/** What a file said at a commit; null where it was not there. */
function textAt(root, commit, path) {
  try {
    return gitIn(root)(['cat-file', 'blob', `${commit}:${path}`]);
  } catch {
    return null;
  }
}

/**
 * Whether a ledger or a budget allows more in its text `now` than in the one
 * `before`, null where there is none: a higher number, or one that is new. The
 * entry of a file that moved keeps what it had, since `scripts/checks/repo/practices.mjs
 * --shrink` writes it under the new path.
 */
export function allowsMore(before, now, moves = new Map()) {
  const was = new Map(numbersIn(JSON.parse(before ?? '{}')));
  const left = pathsLeft(moves);
  return numbersIn(JSON.parse(now ?? '{}')).some(
    ([name, number]) => number > (was.get(name) ?? was.get(left.get(name)) ?? 0),
  );
}

/** Every number in the JSON of a ledger or a budget, each by the names that lead to it. */
function numbersIn(value, above = '') {
  return Object.entries(value).flatMap(([key, inner]) => {
    const name = above ? `${above} ${key}` : key;
    if (typeof inner === 'number') return [[name, inner]];
    return inner && typeof inner === 'object' ? numbersIn(inner, name) : [];
  });
}
