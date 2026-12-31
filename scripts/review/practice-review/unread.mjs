/**
 * What only its author has read, of all that changed since the last reader: the reviewers, or whoever
 * read the fixes after them. A few lines are recorded on the author's word. More of them wait for a
 * second look, and so does each new excuse. What is more than fixes is new work, with a review of its
 * own.
 */
import { join } from 'node:path';
import { textOf } from '../../../.agents/hooks/branch.mjs';
import {
  ASKS_ABOUT_EXCUSES,
  hasToBeRead,
  questionsIn,
  raisedBy,
} from '../../../.agents/hooks/verification.mjs';
import { substance } from '../../../.agents/hooks/visual-change.mjs';
import { counted } from '../../lib/text.mjs';
import { bareOf } from '../../practices/support/text.mjs';
import {
  changeNow,
  changeOfBranch,
  changeThen,
  newSince,
  ROOT,
  shortIdOf,
  textIn,
} from './change.mjs';
import { LEAST_CODE_FOR_JOBS } from './reviewers.mjs';
import { reviewsBefore, START } from './reviews.mjs';

/** From this many lines of code on, fixes are not recorded before somebody else read them. */
const LEAST_CODE_FOR_A_SECOND_LOOK = 30;

export const READ_AGAIN = 'node scripts/review/practice-review.mjs --again';

/** Git writes it above two sides that do not fit, with the id of the commit that has the first. */
const IN_CONFLICT = /^<{7} [0-9a-f]{40}$/m;

/**
 * What nobody but its author has read: how many `lines` of code, the files with new `excuses`, and
 * the ones that did not fit with newer work of others, `inConflict`.
 */
export function unreadIn(review) {
  const since = newSince(review.readLast, review.note);
  const sinceFirst = hadSecondLook(review) ? newSince(review.readFirst, review.note) : since;
  // A line counts when it is new, or gone, in each of these. What was taken out and is back was read
  // before, or `main` has it. What the branch itself had added is no loss to `main`.
  const changes = [since, sinceFirst, changeNow(review), changeOfBranch(review)];
  const { paths } = since.shown;
  const isInConflict = (path) => IN_CONFLICT.test(textIn(since.before, path) ?? '');
  const inConflict = since.isMerged ? paths.filter(isInConflict) : [];
  const read = [review, ...reviewsBefore(ROOT, review)].map(changeThen).map(withoutLayout);
  const linesOf = (all) => ({
    added: (path) => inEach(all, 'added', path),
    removed: (path) => {
      // Of the two sides in a conflict one is always gone. The record names such a file.
      if (inConflict.includes(path)) return [];
      // A file that was gone when it was read is there again where others have edited it since.
      const goneThen = read.flatMap((change) => change.removed(path));
      return without(inEach(all, 'removed', path), goneThen);
    },
  });
  const lines = linesOf(changes.map(withoutLayout));
  // In the settings of a linter the place of a line is what it means.
  const asInTheDiff = linesOf(changes);
  const isLoosened = (path) => changes.every((change) => change.isLoosened(path));
  const isToRead = (path) => hasToBeRead(path) && !saysTheSameAs(since.before, path);
  const aboutExcuses = questionsIn(ROOT).filter(({ id }) => ASKS_ABOUT_EXCUSES.includes(id));
  const raised = aboutExcuses.flatMap((question) => {
    const own = question.takesOut ? asInTheDiff : lines;
    return raisedBy({ paths, isLoosened, ...own }, [question]);
  });
  return {
    lines: codeIn(paths.filter(isToRead), lines),
    excuses: raised.flatMap(({ files }) => files),
    inConflict,
  };
}

/** The lines of a file that the first of these changes adds or removes, and each of the others too. */
function inEach([first, ...others], side, path) {
  const known = others.map((change) => new Set(change[side](path).map(bareOf)));
  return first[side](path).filter((line) => known.every((lines) => lines.has(bareOf(line))));
}

/** A change in which a line that a file had before, in another layout or place, is neither added nor gone. */
const withoutLayout = ({ added, removed, ...change }) => ({
  ...change,
  added: (path) => without(added(path), removed(path)),
  removed: (path) => without(removed(path), added(path)),
});

/** The lines that have no match among the others, each of which matches one. */
function without(lines, others) {
  const matches = Map.groupBy(others, bareOf);
  return lines.filter((line) => matches.get(bareOf(line))?.pop() === undefined);
}

/** Whether a file says what it said in a commit, in another layout or with other comments. */
function saysTheSameAs(commit, path) {
  const then = textIn(commit, path);
  if (then === undefined) return false;
  return substance(path, then) === substance(path, textOf(join(ROOT, path)) ?? '');
}

const hadSecondLook = ({ readFirst, readLast }) => readFirst !== readLast;
const lastLookAt = (review) => (hadSecondLook(review) ? 'second look' : 'review');

/** The lines that these files gain, or the ones they lose where those are more: one written anew is in both. */
function codeIn(paths, { added, removed }) {
  const linesOf = (side) => paths.flatMap((path) => side(path)).length;
  return Math.max(linesOf(added), linesOf(removed));
}

/** How much of its change the reviewers had to read, in files of whatever kind. */
function codeOf(review) {
  const change = withoutLayout(changeThen(review));
  return codeIn(change.paths.filter(hasToBeRead), change);
}

/** Throws where it is more than fixes. One reader who is told of fixes does not answer for new work. */
export function refuseNewWork(review, { lines }) {
  const most = hadSecondLook(review) ? 0 : codeOf(review);
  if (lines < LEAST_CODE_FOR_JOBS || lines <= most) return;
  throw new Error(
    `nobody but you has read ${counted(lines, 'line')} of code that changed after the ${lastLookAt(review)}. That is more than fixes. Start a review of its own for it: ${START} --base ${shortIdOf(review.readLast)}`,
  );
}

/** Throws while something of it waits for a reader. */
export function refuseUnread(review, unread) {
  refuseNewWork(review, unread);
  const waiting = waitingForSecondLook(review, unread);
  if (!waiting) return;
  throw new Error(
    `nobody but you has read ${waiting} after the ${lastLookAt(review)}. Write .practices/found.md, a line for each finding with what you did about it, and have it read: ${READ_AGAIN}`,
  );
}

/** Enough code waits for one second look, and an excuse for one more. */
function waitingForSecondLook(review, { lines, excuses }) {
  if (lines >= LEAST_CODE_FOR_A_SECOND_LOOK && !hadSecondLook(review)) {
    return `${counted(lines, 'line')} of code that changed`;
  }
  if (excuses.length === 0) return undefined;
  return `the new excuse in ${excuses.map((path) => `\`${path}\``).join(', ')} that came`;
}
