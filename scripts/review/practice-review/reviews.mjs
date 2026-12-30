/**
 * The memory of the review step. A review is kept as a copy of the checkout as somebody read it: a
 * commit on no branch, with a note as its message.
 *
 * - `readFirst` is the copy that the reviewers read, and `readLast` the one that was read last. They
 *   are the same until somebody has read the fixes. What came after `readLast` is unread
 *   (`unread.mjs`).
 * - `note` has the `task`; `base`, the commit that the change was counted from as of that copy;
 *   `below`, the branch that this one was cut from, where that is not `main`; `layers`, the other
 *   branches that had some of what `base` leaves out; `after`, the copy of an earlier review that this
 *   one goes on from; `startedAt`; `readAt`, when that copy was read; and `readFirst`, once the two
 *   copies differ.
 *
 * Each is kept by the name of the branch it was started on, and found by that name alone. After a
 * rename, or on a branch made of the reviewed one, git cannot tell for sure where the work came from,
 * and a wrong guess would let fixes through that nobody has read. So its author says it, with
 * `--started-on`.
 */
import { checkedOut, git, parentsOfNext } from '../../../.agents/hooks/branch.mjs';
import { inShell, shortened } from '../../practices/support/text.mjs';

/**
 * Where git keeps the reviews, by branch. `git push` leaves these refs on the machine. They are not
 * under `refs/worktree/`, since a `git gc` in another worktree clears away what those lead to, and from
 * then on `git fetch` fails in this one.
 */
const REVIEWS = 'refs/practice-review/';
/** The one that was started with no branch checked out, in this worktree alone. */
const REVIEW_OF_NO_BRANCH = 'PRACTICE_REVIEW_HEAD';
/** The name it goes by, which no branch can have. */
const NO_BRANCH = 'HEAD';

/** A week: a branch that is gone may have another name now, and its author has yet to give the old one. */
const KEPT_WITHOUT_ITS_BRANCH_MS = 7 * 24 * 60 * 60 * 1000;
/** To whoever is on a branch without one. */
const MOST_REVIEWS_NAMED = 3;
/** In characters, enough to know a task by. */
const LONGEST_TASK_NAMED = 60;

export const START =
  'node scripts/review/practice-review.mjs --task "<what was asked, in the person\'s words>"';
/** For whoever has no review of this work, and may be on one branch of a stack. */
export const HOW_TO_START = `${START}
On a branch cut from another than \`main\`, add: --base <that branch>`;
/** A review stays on the machine it was started on, so whoever goes on with the branch elsewhere says so. */
const ELSEWHERE =
  'node scripts/review/practice-review.mjs --skip "<where it was reviewed, and what came since>"';

/** A commit on no branch. Its author has a name also where git knows none. */
export const commitOf = (root, tree, message, ...parents) =>
  git(
    root,
    ...['-c', 'user.name=practice-review', '-c', 'user.email=practice-review'],
    ...['commit-tree', tree, '-m', message],
    ...parents.flatMap((parent) => ['-p', parent]),
  ).trim();

/**
 * A copy of the checkout as somebody reads it, with the note of its review. `base` and `readFirst` are
 * parents of it, or a `git gc` would clear them away. `after` is `base`, or comes before it.
 */
export const copyOf = (root, tree, note) =>
  commitOf(
    root,
    tree,
    JSON.stringify({ ...note, readAt: Date.now() }),
    ...[...parentsOfNext(root), note.base, note.readFirst].filter(Boolean),
  );

/** The note of a copy that was read. Any other commit has none. */
export function noteOf(root, commit) {
  const subject = ['rev-list', '--no-walk', '--no-commit-header', '--format=%s', commit];
  const message = git(root, ...subject);
  return message.startsWith('{"') ? JSON.parse(message) : undefined;
}

/**
 * The reviews that one goes on from, the latest first. Between them they read the change from where the
 * first one began: its start, or what its `--base` named.
 */
export function reviewsBefore(root, { note: { after } }) {
  if (!after) return [];
  const before = { readLast: after, note: noteOf(root, after) };
  return [before, ...reviewsBefore(root, before)];
}

const branchOfNow = (root) => checkedOut(root) || NO_BRANCH;

/** Where the review that was started on a branch is kept. */
const placeOf = (branch) => (branch === NO_BRANCH ? REVIEW_OF_NO_BRANCH : `${REVIEWS}${branch}`);

/** The branch whose review is kept there. */
const branchOf = (place) =>
  place === REVIEW_OF_NO_BRANCH ? NO_BRANCH : place.replace(REVIEWS, '');

/** Every review that is kept, the one started last first: `{ place, readFirst, readLast, note }`. */
function reviewsIn(root) {
  const ofBranches = '%(refname) %(objectname) %(contents:subject)';
  const ofNoBranch = `${REVIEW_OF_NO_BRANCH} %H %s`;
  // This one may not be there, and nothing is said of it then.
  const ifThere = ['--no-walk', '--ignore-missing', '--no-commit-header'];
  return [
    git(root, 'for-each-ref', `--format=${ofBranches}`, REVIEWS),
    git(root, 'rev-list', ...ifThere, `--format=${ofNoBranch}`, REVIEW_OF_NO_BRANCH),
  ]
    .flatMap((answer) => answer.split('\n'))
    .filter(Boolean)
    .map((line) => {
      const [place, readLast, ...message] = line.split(' ');
      const note = JSON.parse(message.join(' '));
      return { place, readFirst: note.readFirst ?? readLast, readLast, note };
    })
    .toSorted((a, b) => b.note.startedAt - a.note.startedAt);
}

/** Whether git has room for one of the two alone: they are the same, or as `feat` and `feat/two`. */
const isInTheWay = (place, other) =>
  `${place}/`.startsWith(`${other}/`) || `${other}/`.startsWith(`${place}/`);

/** Clears the review of this branch, and those of branches that are gone: old ones, and any in its way. */
export function clearReview(root) {
  const own = placeOf(branchOfNow(root));
  const branches = git(root, 'for-each-ref', '--format=%(refname)', 'refs/heads/').split('\n');
  const isForgotten = ({ place, note }) =>
    place !== REVIEW_OF_NO_BRANCH &&
    !branches.includes(place.replace(REVIEWS, 'refs/heads/')) &&
    Date.now() - note.startedAt > KEPT_WITHOUT_ITS_BRANCH_MS;
  for (const review of reviewsIn(root)) {
    if (isInTheWay(review.place, own) || isForgotten(review))
      git(root, 'update-ref', '-d', review.place);
  }
}

/** Makes a review the one of this branch, by the copy that was read last. */
export function keepReview(root, readLast) {
  const place = placeOf(branchOfNow(root));
  if (reviewsIn(root).some((kept) => kept.place === place && kept.readLast === readLast)) return;
  clearReview(root);
  // With a reflog: a `git gc` goes by that of `PRACTICE_REVIEW_HEAD`, and not by the ref itself.
  git(root, 'update-ref', '--create-reflog', place, readLast);
}

/** The first words of what a review was given as its task. */
export const nameOf = ({ note: { task = '(none was given)' } }) =>
  shortened(task, LONGEST_TASK_NAMED);

/** That no review was started on a branch, and how to go on. */
function noReviewText(branch, reviews) {
  const where = branch === NO_BRANCH ? 'here, with no branch checked out' : `on \`${branch}\``;
  const none = `no review was started ${where}. Start one: ${HOW_TO_START}
If it was reviewed in another checkout, and only a merge or a small fix came since: ${ELSEWHERE}`;
  if (reviews.length === 0) return none;
  const named = reviews.slice(0, MOST_REVIEWS_NAMED).map((review) => ({
    name: inShell(branchOf(review.place)),
    asked: nameOf(review),
  }));
  const widest = Math.max(...named.map(({ name }) => name.length));
  const lines = named.map(({ name, asked }) => `  --started-on ${name.padEnd(widest)}   ${asked}`);
  return `${none}
If this is work that was reviewed under another name, give the same command again with that name:
${lines.join('\n')}`;
}

/**
 * The review of this branch, or the one that `startedOn` names, unless the branch has a newer one of
 * this work (`isOfThisWork`). It throws when there is none, with a sentence that says how to go on.
 */
export function startedReview(root, isOfThisWork, startedOn = branchOfNow(root)) {
  const here = branchOfNow(root);
  const reviews = reviewsIn(root);
  const isOfAnotherLayer = ({ note }) => note.layers?.includes(here) ?? false;
  const reviewOf = (branch) => reviews.find(({ place }) => place === placeOf(branch));
  const named = reviewOf(startedOn);
  if (!named) {
    const others = reviews.filter((review) => !isOfAnotherLayer(review));
    throw new Error(noReviewText(startedOn, others));
  }
  if (isOfAnotherLayer(named)) {
    throw new Error(
      `the review of \`${startedOn}\` left out work that this branch had by then. Leave --started-on out, or start one for this work: ${HOW_TO_START}`,
    );
  }
  const own = reviewOf(here);
  if (own?.note.startedAt > named.note.startedAt && isOfThisWork(own)) {
    throw new Error(
      'a newer review was started here. Leave --started-on out to go on with that one',
    );
  }
  // The same one, which may have had its second look on either branch since.
  const isOwn = own?.note.startedAt === named.note.startedAt && own.note.readAt > named.note.readAt;
  return isOwn ? own : named;
}
