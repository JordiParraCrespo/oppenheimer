/**
 * Whether a review is of the work that is here now. It is found by the name of its branch, and a name
 * is used again, `main` most of all. The review of the work before has read nothing of what is here.
 */
import { filesToReview } from '../../../.agents/hooks/verification.mjs';
import { bareOf } from '../../practices/support/text.mjs';
import { changeNow, changeThen, ROOT } from './change.mjs';

/**
 * Of the lines that a review read, or of those of now where they are fewer. In nearly all of this
 * repository's pull requests a quarter and more of what one of their commits had was still there at
 * the end, and the next one under the same name had an eighth of it at most.
 */
const LEAST_IN_COMMON = 1 / 4;
/** One fix may write fewer lines than this anew, and a change that only deletes has none: its files tell. */
const LEAST_LINES_TO_TELL_BY = 10;
/** In characters. A `return undefined;` or a `} catch (error) {` is in every change. */
const LONGEST_LINE_OF_ANY_CODE = 20;

export function isOfThisWork(review) {
  const [then, now] = [changeThen(review), changeNow(review)];
  // All that it read is taken out again. What is left was there before its base, or needs no review.
  if (filesToReview(ROOT, now).length === 0) return true;
  const read = linesOf(then);
  if (areAlike(read, linesOf(now))) return true;
  return read.size < LEAST_LINES_TO_TELL_BY && areAlike(filesOf(then), filesOf(now));
}

/** Each line that a change adds, once and wherever it stands: a fix may move it, and indent it otherwise. */
const linesOf = ({ shown, added }) =>
  new Set(
    shown.paths
      .flatMap((path) => added(path))
      .map((line) => line.trim())
      .filter((line) => line.length > LONGEST_LINE_OF_ANY_CODE)
      .map(bareOf),
  );

const filesOf = ({ shown }) => new Set(shown.paths);

/** Whether two sets have enough of the smaller one in common, and anything at all. */
function areAlike(one, other) {
  const inBoth = one.intersection(other).size;
  return inBoth > 0 && inBoth >= LEAST_IN_COMMON * Math.min(one.size, other.size);
}
