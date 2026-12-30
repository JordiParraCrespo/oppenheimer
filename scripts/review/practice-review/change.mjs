/**
 * What git says of the change that is reviewed, and of what is new since a copy of it was read. A
 * branch also takes in the work of others, from `main` and from the branch that it was cut from. That
 * is not its author's, so it is merged into whatever the checkout is compared with, and does not show.
 */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  branchBase,
  checkedOut,
  fetchBranch,
  git,
  parentsOfNext,
  remoteHas,
} from '../../../.agents/hooks/branch.mjs';
import { changeSince, treeOf } from '../../../.agents/hooks/change-since.mjs';
import { isShown } from '../../../.agents/hooks/verification.mjs';
import { isCode } from '../../practices/support/paths.mjs';
import { commitOf, noteOf } from './reviews.mjs';

export const ROOT = fileURLToPath(new URL('../../..', import.meta.url)).replace(/\/$/, '');

/** What git prints, without the line end. It throws when git refuses. */
const askGit = (...args) => git(ROOT, ...args).trim();

/** The same, line by line. */
const linesFromGit = (...args) =>
  askGit(...args)
    .split('\n')
    .filter(Boolean);

/** What git prints, and nothing where it has no answer. */
function askGitIfAny(...args) {
  try {
    return askGit(...args);
  } catch {
    return '';
  }
}

/** Whether a commit is another one or comes before it. */
const isIn = (commit, other) =>
  spawnSync('git', ['merge-base', '--is-ancestor', commit, other], { cwd: ROOT }).status === 0;

let treeOfRun;
/** The checkout as it is, as a tree of git's. One for each run, so that all it says is of the same files. */
function checkoutNow() {
  treeOfRun ??= treeOf(ROOT);
  return treeOfRun;
}

/** The change of the branch since `base`, committed or not, and what was asked for it. */
export function readChange({ task, base }) {
  const now = checkoutNow();
  return { ...sortedOut(changeSince(ROOT, base, now)), root: ROOT, base, now, task };
}

/**
 * A change (`changeSince`), and what a brief says of it: what is `shown`, and
 * what is `leftOut` because a tool wrote it from something shown. No tool
 * writes a ledger that lets more through, so that one is shown. `code` counts
 * the added lines of production code.
 */
function sortedOut(change) {
  const linesIn = (paths) => paths.flatMap((path) => change.added(path)).length;
  const shown = change.paths.filter((path) => isShown(change, path));
  const leftOut = change.paths.filter((path) => !shown.includes(path));
  return {
    ...change,
    shown: { paths: shown, lines: linesIn(shown) },
    leftOut: { paths: leftOut, lines: linesIn(leftOut) },
    code: linesIn(change.paths.filter(isCode)),
  };
}

const idOf = (name) => askGitIfAny('rev-parse', '--verify', '--quiet', `${name}^{commit}`);

/** The branches that this run has fetched. Several questions need the same one. */
const fetched = new Set();

/** Fetches a branch: the server may have merged it in since, or may be the only one that has it. */
function refresh(branch) {
  if (fetched.has(branch)) return;
  fetched.add(branch);
  fetchBranch(ROOT, branch);
}

/** The branch that a ref is, here or on the remote. Nothing for any other ref. */
const branchIn = (ref) => /^refs\/(?:heads|remotes\/origin)\/(.+)$/.exec(ref)?.[1];

/** Why a name stands for nothing here, and what to do about it. */
function whyUnknown(name, branch) {
  const isThere = remoteHas(ROOT, branch);
  if (isThere) {
    return `\`${branch}\` is on the remote and could not be fetched. \`git fetch origin ${branch}\` says why. Then run this again`;
  }
  const missing = `there is no branch or commit \`${name}\` here, and the remote`;
  return isThere === false
    ? `${missing} has no branch of that name. A commit that only the remote has is named by its full id. If it was a branch, and is merged into \`main\`: git merge origin/main, and leave --base out`
    : `${missing} does not answer. Once it does, \`git fetch origin\`, and run this again`;
}

/** What `--base` names: a branch `below` this one, also one that only the server has, or a `commit`. */
function named(name) {
  const branch = name.replace(/^origin\//, '');
  if (!idOf(name)) refresh(branch);
  const known = [name, `origin/${branch}`].find(idOf);
  if (!known) throw new Error(whyUnknown(name, branch));
  const below = branchIn(askGit('rev-parse', '--symbolic-full-name', known));
  // The name of the branch itself stands for what is committed on it.
  const isBelow = below && below !== checkedOut(ROOT);
  return isBelow ? { below } : { commit: idOf(known) };
}

/**
 * Where this branch left another one, or a commit: nowhere when they have no commit in common here,
 * and in more than one place once each of the two has merged `main`.
 */
const whereItLeft = (other) =>
  askGitIfAny('merge-base', '--all', other, ...parentsOfNext(ROOT))
    .split('\n')
    .filter(Boolean);

/** The branch below as it is here, and as it is on the remote, where this one has left it somewhere. */
function copiesOfBelow(below) {
  if (!below) return [];
  refresh(below);
  const copies = [`refs/heads/${below}`, `refs/remotes/origin/${below}`];
  return copies.filter((copy) => whereItLeft(copy).length > 0);
}

/** Where it left the branch below, by both copies of that one. */
const whereItLeftBelow = (below) => copiesOfBelow(below).flatMap(whereItLeft);

/** The branches, here and on the remote, that git gives for at least one of these commits. */
function branchesThat(how, commits) {
  // Without a commit it gives every branch there is.
  if (commits.length === 0) return new Set();
  const asked = commits.flatMap((commit) => [how, commit]);
  const places = ['refs/heads/', 'refs/remotes/origin/'];
  const refs = linesFromGit('for-each-ref', '--format=%(refname)', ...asked, ...places);
  // It is no branch, but a name for the one that a clone starts on.
  return new Set(refs.filter((ref) => ref !== 'refs/remotes/origin/HEAD').map(branchIn));
}

/**
 * The other branches that have some of what a base leaves out. A review from that base answers on
 * none of them. A branch that ends at the same commit as this one is this one, by another name.
 */
function otherLayers(base) {
  const leftOut = linesFromGit('rev-list', base, `^${branchBase(ROOT)}`);
  // Before its first commit this branch ends where the one below it does.
  const end = isIn('HEAD', base) ? [] : ['HEAD'];
  const ownNames = branchesThat('--points-at', end).add(checkedOut(ROOT));
  return [...branchesThat('--contains', leftOut).difference(ownNames)];
}

/** What the change is counted from: where the branch left `main`, or what `--base` named. */
export function cutFrom(name) {
  const { below, commit } = name === undefined ? { below: 'main' } : named(name);
  const ofMain = branchBase(ROOT);
  if (below === 'main') return { base: ofMain };
  const note = commit && noteOf(ROOT, commit);
  // A refusal names a copy that was read. It has what was not committed then.
  if (note) {
    const { below: under, layers } = note;
    return { below: under, layers, base: withWorkOfOthers(commit, under), after: commit };
  }
  // One that `main` has was named to have more read than the branch.
  if (commit && isIn(commit, ofMain)) return { base: commit };
  const [left] = below ? whereItLeftBelow(below) : whereItLeft(commit);
  if (!left) {
    throw new Error(
      `this branch and \`${name}\` have no commit in common here. If one was fetched with a depth: git fetch --unshallow origin. If not, give --base the commit that this branch's own work comes after`,
    );
  }
  const base = withWorkOfOthers(left, below);
  return { below, layers: otherLayers(base), base };
}

/** A commit with another merged in, as git does it: what does not fit has both sides, between conflict marks. */
function withMerged(commit, other) {
  if (isIn(other, commit)) return commit;
  const merge = ['merge-tree', '--write-tree', commit, other];
  const { status, stdout, stderr } = spawnSync('git', merge, { cwd: ROOT, encoding: 'utf8' });
  // 1 says that something did not fit.
  if (status !== 0 && status !== 1) {
    throw new Error(`\`git ${merge.join(' ')}\`, which needs git 2.38: ${stderr.trim()}`);
  }
  return commitOf(ROOT, stdout.split('\n')[0], 'merged', commit, other);
}

/** A commit with the newer work of others that the branch has taken in, from below it and from `main`. */
const withWorkOfOthers = (commit, below) =>
  [...whereItLeftBelow(below), branchBase(ROOT)].reduce(withMerged, commit);

/** Answers for each review once: with many files it takes seconds, and several questions need the answer. */
function onceForEach(answerFor) {
  const answers = new Map();
  return (review) => {
    if (!answers.has(review.readLast)) answers.set(review.readLast, answerFor(review));
    return answers.get(review.readLast);
  };
}

/** The change of a review as it was read last. */
export const changeThen = onceForEach(({ readLast, note }) =>
  sortedOut(changeSince(ROOT, note.base, readLast)),
);

/** The same change as it is now: with what its author did since, and without the newer work of others. */
export const changeNow = onceForEach(({ readLast, note }) => {
  const isMerged = withWorkOfOthers(readLast, note.below) !== readLast;
  // Otherwise it stays, also one from before the branch left `main`, named to have more read.
  const base = isMerged ? withWorkOfOthers(note.base, note.below) : note.base;
  return readChange({ ...note, base });
});

/** What the branch changes of `main`, and of the branch below as that is by now, wherever its review started. */
export const changeOfBranch = ({ note: { below } }) =>
  changeSince(ROOT, copiesOfBelow(below).reduce(withMerged, branchBase(ROOT)), checkoutNow());

/** The files that the branch had changed where a review starts, which that review has not read. */
export const changedBefore = ({ note }) =>
  changeSince(ROOT, branchBase(ROOT), withWorkOfOthers(note.base, note.below)).paths;

/** What is new since a copy was read. */
export function newSince(copy, { below }) {
  const before = withWorkOfOthers(copy, below);
  const now = checkoutNow();
  return { ...sortedOut(changeSince(ROOT, before, now)), before, now, isMerged: before !== copy };
}

/** What a file says in a commit; nothing where it is not there. */
export function textIn(commit, path) {
  try {
    return git(ROOT, 'cat-file', 'blob', `${commit}:${path}`);
  } catch {
    return undefined;
  }
}

/** A name for a commit that is short enough for a message. */
export const shortIdOf = (commit) => askGit('rev-parse', '--short', commit);
