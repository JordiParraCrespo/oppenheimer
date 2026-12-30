#!/usr/bin/env node
/**
 * Has a change reviewed against the rules no script can judge. Each is a
 * question in `scripts/practices/questions/<area>.json`; this finds the ones the
 * branch's change raises, committed or not, and writes a brief for each reviewer
 * to `.practices/`, named after the areas in it (`api+console.md`). A question
 * that names a `job` has, in a large change, a reviewer who does nothing else,
 * told how to look by `scripts/practices/jobs/<job>.md`. The changed files that
 * no question is about are named, for their author to read again. What the author
 * then changes nobody has read, so `--again` writes a brief for one more reader: of
 * what is new since the review, beside the author's list of what was found. The
 * `practice-review` skill says when to run it and what to do with the answers, and
 * `--help` lists the commands.
 *
 * `--record` and `--skip` answer the verification guard (`.agents/hooks/verify-guard.mjs`),
 * which asks for the review before the branch is pushed. `--record` is refused where no
 * review of this work was started on the branch, and while something that came after it waits:
 * larger fixes and new excuses for a reader, and new work for a review of its own
 * (`practice-review/unread.mjs`).
 */
import { checkedOut, refreshMain } from '../../.agents/hooks/branch.mjs';
import { readCommandLine } from '../../.agents/hooks/command-line.mjs';
import { isMain } from '../../.agents/hooks/is-main.mjs';
import {
  changeFor,
  leftToTheAuthor,
  listed,
  questionsIn,
  raisedBy,
  record,
} from '../../.agents/hooks/verification.mjs';
import { counted } from '../practices/support/text.mjs';
import { briefOf, briefOfFixes, SECOND_LOOK, sizeOf } from './practice-review/briefs.mjs';
import {
  changedBefore,
  changeNow,
  cutFrom,
  newSince,
  ROOT,
  readChange,
  shortIdOf,
} from './practice-review/change.mjs';
import { bringListOf, clearBriefs, listOfFound, writeBrief } from './practice-review/folder.mjs';
import { reviewersFor } from './practice-review/reviewers.mjs';
import {
  clearReview,
  copyOf,
  HOW_TO_START,
  keepReview,
  nameOf,
  reviewsBefore,
  START,
  startedReview,
} from './practice-review/reviews.mjs';
import { isOfThisWork } from './practice-review/same-work.mjs';
import { READ_AGAIN, refuseNewWork, refuseUnread, unreadIn } from './practice-review/unread.mjs';

const RECORD =
  'node scripts/review/practice-review.mjs --record "<what the review found and what was done>"';

async function writeBriefs({ task, base }) {
  const note = { task, ...cutFrom(base), startedAt: Date.now() };
  const change = readChange(note);
  if (base !== undefined && change.paths.length === 0) {
    throw new Error(
      `nothing has changed since \`${base}\`. --base names the branch that this one was cut from, or a commit before the work`,
    );
  }
  const raised = raisedBy(change, questionsIn(ROOT));
  const left = leftToTheAuthor(change, raised);
  const reviewers = await Promise.all(
    reviewersFor(raised, change.code).map(async (reviewer) => ({
      ...reviewer,
      brief: await briefOf(reviewer, change),
    })),
  );
  const copy = copyOf(ROOT, change.now, note);
  console.log(`${sizeOf(change.shown)} since ${base ?? 'main'}.`);
  if (raised.length + left.length === 0) {
    // What came after a base is a part, and the last review still answers for the rest.
    if (base === undefined) {
      sayWhereItIs(clearBriefs(note.startedAt));
      clearReview(ROOT);
    }
    console.log('Nothing in it has to be read, and no question is about it: it needs no review.');
    return;
  }
  // Only once nothing can fail any more: until then the last review is the one there is.
  sayWhereItIs(clearBriefs(note.startedAt));
  keepReview(ROOT, copy);
  if (reviewers.length > 0) writeBriefOfEach(reviewers, change);
  if (left.length > 0) console.log(leftText(left));
  console.log(nextText(reviewers.length > 0));
}

function sayWhereItIs(aside) {
  if (!aside) return;
  console.log(
    `The list in .practices/found.md was of another review. It is in .practices/${aside} now.`,
  );
}

/** All that a reviewer is given: they have not seen the conversation, and need not. */
const lineFor = (brief) => `Read ${brief} and do what it says.`;

function writeBriefOfEach(reviewers, { task }) {
  const asked = reviewers.flatMap(({ questions }) => questions).length;
  console.log(
    `${counted(asked, 'question')} for ${counted(reviewers.length, 'reviewer')}. ` +
      'Start them all at once, each a fresh agent that only reads, and give each its line below and nothing else:\n',
  );
  for (const { name, brief } of reviewers) console.log(lineFor(writeBrief(name, brief)));
  if (!task) {
    console.log(
      '\nThey cannot tell whether the change does what was asked: write the briefs again with --task "<it, in the person\'s words>".',
    );
  }
  console.log('');
}

/** For whoever made the change: what to do once they have read, or have their answers. */
function nextText(hasReviewers) {
  if (!hasReviewers) return `When what holds up is fixed: ${RECORD}`;
  return `When what holds up is fixed, and .practices/found.md has a line for each finding: ${READ_AGAIN}
Then, or at once when the fixes are a few lines: ${RECORD}`;
}

/** For whoever made the change: what no reviewer answers for. */
function leftText(files) {
  return `No question is about these, so nobody but you looks at them. Read each one again, line by line, beside what was asked and the rules of its folder, and say in the record what you found:

${files.map((file) => `  ${file}\n`).join('')}`;
}

/** The review of this work. It is the branch's own from then on. */
function reviewOfThis(startedOn) {
  const review = startedReview(ROOT, isOfThisWork, startedOn);
  if (!isOfThisWork(review)) {
    const before = reviewsBefore(ROOT, review).find(isOfThisWork);
    const start = before ? `${START} --base ${shortIdOf(before.readLast)}` : HOW_TO_START;
    const where = startedOn ? `on \`${startedOn}\`` : 'here';
    throw new Error(
      `the review that was started ${where} is of other work: little of what it read is in this change. Its task was: ${nameOf(review)}\nStart one for this work: ${start}`,
    );
  }
  keepReview(ROOT, review.readLast);
  return review;
}

/** Writes the brief of the one who reads the fixes, beside their author's list of what was found. */
function writeSecondLook(startedOn) {
  const review = reviewOfThis(startedOn);
  refuseNewWork(review, unreadIn(review));
  const { readFirst, note } = review;
  sayWhereItIs(bringListOf(note.startedAt));
  const found = listOfFound();
  if (!found) {
    throw new Error(
      'the reader needs your list. Write .practices/found.md, a line for each finding: what you did about it, or why you left it',
    );
  }
  const fixes = newSince(readFirst, note);
  if (fixes.shown.paths.length === 0) {
    console.log(
      'Nothing that a person wrote has changed since the review: there is no fix to read.',
    );
    return;
  }
  const change = changeNow(review);
  const brief = writeBrief(SECOND_LOOK, briefOfFixes(change, found, fixes));
  keepReview(ROOT, copyOf(ROOT, change.now, { ...note, base: change.base, readFirst }));
  console.log(`${sizeOf(fixes.shown)} since the review. Start one fresh agent that only reads, and give it its line below and nothing else:

${lineFor(brief)}

When what holds up is fixed: ${RECORD}`);
}

/** Notes how the change, as it is now, was answered. */
function answer(kind, note, startedOn) {
  if (note.trim() === '') throw new Error(`--${kind} needs its text, in quotes`);
  const change = changeFor(ROOT, 'practices');
  if (!change) {
    console.log('It needs no review: there is nothing to record.');
    return;
  }
  const review = kind === 'record' ? reviewOfThis(startedOn) : undefined;
  const missed = review ? missedBy(review, change) : [];
  const ofItsReview = review ? textOfItsReview(review, missed) : '';
  // Once this branch is merged into the one below, that one is the same change, and there the record
  // would answer for what nobody has read.
  const onlyOn = missed.length > 0 ? checkedOut(ROOT) : undefined;
  record(ROOT, 'practices', { kind, note, onlyOn }, { change });
  console.log(
    `Recorded for ${counted(change.files.length, 'changed file')} as they are now, in .practices/reviewed.json.${ofItsReview}`,
  );
}

/** What a record says of its review. It throws while something of the change waits for a reader. */
function textOfItsReview(review, missed) {
  const unread = unreadIn(review);
  refuseUnread(review, unread);
  const task = `${partText(review, missed)} The task of its review was: ${nameOf(review)}`;
  if (unread.inConflict.length === 0) return task;
  return `${task}\nThese did not fit with the work of others that came in since, and only you have read how they were put together: ${unread.inConflict.join(', ')}`;
}

/** The first of the reviews that this one goes on from, or itself. */
const firstOf = (review) => reviewsBefore(ROOT, review).at(-1) ?? review;

/** The files that the branch had changed where its review begins, as with a base: nobody read that part. */
function missedBy(review, { files }) {
  const before = new Set(changedBefore(firstOf(review)));
  return files.filter((path) => before.has(path));
}

/** That a review with a base read only a part of the branch, and which files it missed. */
function partText(review, missed) {
  if (missed.length === 0) return '';
  const { below } = firstOf(review).note;
  const base = below ? `\`${below}\`` : 'its --base';
  return ` Its review read only what came after ${base}, and not the earlier changes in ${listed(ROOT, missed)}.`;
}

const USAGE = `
node scripts/review/practice-review.mjs --task "<what was asked, in the person's words>"
  --base <branch>         for a branch cut from that one and not from main; a commit does too
node scripts/review/practice-review.mjs --again
${RECORD}
  --started-on <branch>   with either of the two, for work that was reviewed under that name
node scripts/review/practice-review.mjs --skip "<why no review is needed>"
`;

async function main() {
  const text = { type: 'string' };
  const again = { type: 'boolean' };
  const { values } = readCommandLine(USAGE, {
    options: { task: text, base: text, again, record: text, skip: text, 'started-on': text },
  });
  if (values.again && (values.task ?? values.base) !== undefined) {
    throw new Error(
      '--again goes on with the review that was started, with its task and its base, so it takes neither. Write what was asked since in .practices/found.md, which its reader is given, or start another review with the whole task',
    );
  }
  const startedOn = values['started-on'];
  if (startedOn !== undefined && !values.again && values.record === undefined) {
    throw new Error(
      '--started-on says which review --again or --record goes on with, so it needs one of them',
    );
  }
  // What the server has merged into the branch is in no ref here yet, and would count as the author's.
  refreshMain(ROOT, { now: true });
  if (values.record !== undefined) answer('record', values.record, startedOn);
  else if (values.skip !== undefined) answer('skip', values.skip);
  else if (values.again) writeSecondLook(startedOn);
  else await writeBriefs(values);
}

if (isMain(import.meta.url)) {
  try {
    await main();
  } catch (error) {
    console.error(`practice-review: ${error.message}`);
    process.exit(2);
  }
}
