// What a branch must have been checked against before it is published, beside
// its screenshots: the one definition, read by the verification guard
// (`verify-guard.mjs`), by `scripts/stack/stack.mjs verified|skip`, by the bot
// evals (`scripts/evals/bot-turn.ts`) and by `scripts/review/practice-review.mjs`,
// which record what they cover.
//
// Three checks, each a set of paths, the fingerprint of the branch's change to
// them (`branchChange` in `visual-change.mjs`) and the file that answers it:
//
// - `stack`: code that runs in the product (the API, the runner, the console,
//   the packages they import). In a cloud session (`CLAUDE_CODE_REMOTE=true`),
//   where the SessionStart hook brought the local stack up, it is answered by
//   `.stack/verified.json`: `node scripts/stack/stack.mjs verified "<what you
//   ran and saw>"` (which needs the API answering), or `… skip "<why>"`.
// - `evals`: anything agentic, i.e. what a model is shown or can call: the
//   bots (prompts, tools, policies), the agent engines and the LLM package,
//   and the other features that ask a model (session titles and the voice
//   polish). Everywhere, answered by `.evals/passed.json`:
//   an eval (`pnpm eval:*`, `scripts/evals/`) that exits green records itself
//   there, or `node scripts/evals/record.mjs --skip "<why>"`.
// - `practices`: the rules that take judgment. Each is a question in
//   `scripts/practices/questions/`, whose `paths` count here, tests and
//   documents included, and so does every other file that has to be read
//   (`hasToBeRead`). Everywhere, once the change has such a file or raises a
//   question, answered by `.practices/reviewed.json`: `node
//   scripts/review/practice-review.mjs --record "<what the review found and what was
//   done>"`, or `… --skip "<why>"`. The script refuses a record where no review
//   of this work was started, and while what came after it waits for a reader or
//   for a review of its own. The record of a review that left something of the
//   change out answers on its own branch alone.
//
// A record answers the change it was made for: its fingerprint is of what
// those files say. An edit to a comment or a reformat keeps it in TypeScript,
// JavaScript, CSS and JSON (`substance` in `visual-change.mjs`). Any other
// edit asks again, and so does a new excuse, which often is only a comment
// (`excusesInComments`): one that came after the review was read by nobody.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, matchesGlob } from 'node:path';
import { checkedOut } from './branch.mjs';
import { changeSince } from './change-since.mjs';
import { isCommentLine, isGenerated, isLedgerOrBudget, isSample } from './file-kinds.mjs';
import { branchChange } from './visual-change.mjs';

const REVIEW = 'scripts/review/practice-review.mjs';
const QUESTIONS = 'scripts/practices/questions';
/** The questions about what a check lets through. Each new excuse has a reader, however small it is. */
export const ASKS_ABOUT_EXCUSES = [
  'excuse-is-true',
  'exception-in-a-check-is-true',
  'linter-asks-as-much-as-before',
];
/** Where a push is refused; the rest are counted. */
const MOST_FILES_NAMED = 6;

/**
 * Beside the code, never what runs: tests, stories, docs, eval reports. A
 * prompt is Markdown and is what a model reads, so it is not a doc.
 */
const NOT_RUNTIME = [
  /\/__tests__\//,
  /\.(spec|test|stories)\.[cm]?[jt]sx?$/,
  /^(?!.*\/prompts\/).*\.md$/,
  /_test\.go$/,
  /\/evals\/.*\/reports\//,
];

/** What else does no harm unread: tests and what they use, notes, pictures, fonts and sounds. */
const HARMLESS = [
  /^(e2e|product)\//,
  /(^|\/)testdata\//,
  /\.spec-support\.ts$/,
  /\.(png|jpe?g|gif|webp|svg|ico|icns|woff2|ogg)$/,
];

/**
 * Whether somebody has to read a change to this file, even where no question is
 * about it. That is every file in none of the lists: one of a kind that nobody
 * thought of is asked for, and not let through as if it did nothing.
 */
export const hasToBeRead = (path) =>
  !isGenerated(path) &&
  !isSample(path) &&
  ![...NOT_RUNTIME, ...HARMLESS].some((kind) => kind.test(path));

export const CHECKS = {
  stack: {
    title: 'on the local stack',
    paths: [
      /^apps\/api\/src\//,
      /^apps\/runner\/(?!docs\/)/,
      /^packages\/go\//,
      /^apps\/web\/src\//,
      /^packages\/shared\/src\//,
      /^packages\/backend\/[^/]+\/src\//,
      /^packages\/agents-sdk\/src\//,
      /^packages\/frontend\/[^/]+\/src\//,
      /^packages\/frontend\/design-system\/web\/src\//,
    ],
    record: '.stack/verified.json',
    // A laptop runs what its owner chooses; a cloud session has the stack up.
    applies: () => process.env.CLAUDE_CODE_REMOTE === 'true',
  },
  evals: {
    title: 'by an eval',
    paths: [
      /^apps\/api\/src\/bots-chat\//,
      /^apps\/api\/src\/bots\/(.+\/)?domain\//,
      /^packages\/backend\/agents\/src\//,
      /^packages\/backend\/engine\/src\//,
      /^packages\/agents-sdk\/src\//,
      /^packages\/backend\/llm\/src\//,
      // The guide a bot reads to answer how the product works.
      /^packages\/shared\/src\/guide\//,
      /^apps\/api\/src\/.+\/domain\/prompts\//,
      // Wherever in the module they are: a part of it can move into a module of its own.
      /^apps\/api\/src\/sessions\/(.+\/)?session-(name\.policy|naming\.resolver)\.ts$/,
      /^apps\/api\/src\/voice\/(.+\/)?(application\/(.+\/)?voice-polish|infrastructure\/polish-llm)/,
    ],
    record: '.evals/passed.json',
    applies: () => true,
  },
  practices: {
    title: 'by a fresh reviewer',
    record: '.practices/reviewed.json',
    // A checkout pruned of the review, or older than it, has no way to answer.
    applies: (root) => existsSync(join(root, REVIEW)),
  },
};

export function matcher(check) {
  return (path) =>
    check.paths.some((re) => re.test(path)) && !NOT_RUNTIME.some((re) => re.test(path));
}

/** The branch's change to `name`'s paths: `{ files, fingerprint }`, or null. */
export function changeFor(root, name, options) {
  const change = branchChange(root, options);
  const files = filesFor(root, name, change);
  if (files.length === 0) return null;
  return { base: change.base, files, fingerprint: fingerprintFor(root, name, change, files) };
}

/** What a record answers for: what the files say and, in a review, the excuses in their comments. */
function fingerprintFor(root, name, change, files) {
  const said = change.fingerprintOf(files);
  if (name !== 'practices') return said;
  const excuses = excusesInComments(root, change.base);
  if (excuses.length === 0) return said;
  const digest = createHash('sha256').update(excuses.join('\n')).digest('hex');
  return `${said}-${digest.slice(0, 16)}`;
}

/** From where a comment begins on its line. */
const COMMENT = /(\/\/|\/\*|^\s*\*).*$/;

/** The comments added since `base` that a question about excuses asks about, each with its file. */
function excusesInComments(root, base) {
  const { paths, added } = changeSince(root, base);
  const asked = questionsIn(root).filter(
    ({ id, inComments }) => inComments === true && ASKS_ABOUT_EXCUSES.includes(id),
  );
  return asked.flatMap((question) => {
    const patterns = patternsOf(question.adds);
    const isExcuse = (comment) => patterns.some((pattern) => pattern.test(comment));
    const commentsIn = (path) => added(path).map((line) => COMMENT.exec(line)?.[0].trim() ?? '');
    return paths
      .filter((path) => isIn(question.paths, path))
      .flatMap((path) => commentsIn(path).filter(isExcuse).map((comment) => `${path} ${comment}`));
  });
}

/** The files of a `branchChange` that `name`'s record answers for. */
function filesFor(root, name, change) {
  if (name === 'practices') return filesToReview(root, change);
  return change.paths.filter(matcher(CHECKS[name]));
}

/**
 * The files a review answers for: those the questions are about, and those that
 * have to be read whoever is asked. None when the change has no such file and
 * raises no question: `scripts/review/practice-review.mjs` says of the same changes
 * that they need no review.
 */
export function filesToReview(root, { base, paths }) {
  const questions = questionsIn(root);
  const isAskedAbout = isInAny(questions.flatMap((question) => question.paths));
  const files = paths.filter((path) => isAskedAbout(path) || hasToBeRead(path));
  // Most changes have one, and then nobody needs the diff.
  if (files.some(hasToBeRead)) return files;
  return raisedBy(changeSince(root, base), questions).length > 0 ? files : [];
}

/** The changed files that have to be read and that no `raised` question is about: only their author will. */
export function leftToTheAuthor({ paths }, raised) {
  const asked = new Set(raised.flatMap(({ files }) => files));
  return paths.filter((path) => hasToBeRead(path) && !asked.has(path));
}

/** The reviewers' questions in the checkout at `root`, each with its `area`: the file it is in. */
export function questionsIn(root) {
  const directory = join(root, QUESTIONS);
  if (!existsSync(directory)) return [];
  return readdirSync(directory)
    .filter((file) => file.endsWith('.json'))
    .flatMap((file) => {
      const area = file.replace(/\.json$/, '');
      return questionsOf(root, `${QUESTIONS}/${file}`).map((question) => ({ ...question, area }));
    });
}

/** The questions in a file. Throws a sentence that names the file when they cannot be asked. */
function questionsOf(root, file) {
  const text = readFileSync(join(root, file), 'utf8');
  let questions;
  try {
    questions = JSON.parse(text);
  } catch (error) {
    throw new Error(`\`${file}\` cannot be read: ${error.message}`);
  }
  if (!Array.isArray(questions)) throw new Error(`\`${file}\` is not a list of questions`);
  for (const [at, question] of questions.entries()) {
    const flaw = flawOf(question ?? {});
    if (flaw) throw new Error(`Question ${question?.id ?? at + 1} in \`${file}\` ${flaw}`);
  }
  return questions;
}

/** Why a question can never be raised, or null. */
function flawOf({ paths, adds, takesOut }) {
  const isList = Array.isArray(paths) && paths.every((path) => typeof path === 'string');
  if (!isList) return 'has no `paths`, the list of globs it is about';
  if (takesOut === true && !adds) return 'has `takesOut: true`, and no `adds` that a line can match';
  try {
    patternsOf(adds);
    patternsOf(takesOut);
  } catch (error) {
    return `has a pattern that does not compile: ${error.message}`;
  }
  return null;
}

/** The `adds` or the `takesOut` of a question: one pattern, or a list of them with a theme each. A line matches one. */
const patternsOf = (patterns = []) => [patterns].flat().map((pattern) => new RegExp(pattern));

/**
 * The questions a change (`changeSince`) raises, each with its `files`: the
 * changed ones in its `paths` that a reviewer is shown and that also gain a line
 * matching its `adds` or lose one matching its `takesOut`, where it has either.
 * With `takesOut: true` a line that goes is held against `adds` as well. A line
 * with nothing but a comment on it counts only with `inComments`.
 */
export function raisedBy(change, questions) {
  const shown = change.paths.filter((path) => isShown(change, path));
  return questions
    .map((question) => {
      const isAbout = (path) => isIn(question.paths, path) && hasItsLine(change, path, question);
      return { ...question, files: shown.filter(isAbout) };
    })
    .filter(({ files }) => files.length > 0);
}

/** Whether a reviewer sees a file: of what a tool wrote, only a ledger that lets more through. */
export const isShown = ({ isLoosened }, path) => !isGenerated(path) || isLoosened(path);

/** A ledger or a budget counts when it lets more through: a lower number is a line too, and no new excuse. */
function hasItsLine({ added, removed, isLoosened }, path, { adds, takesOut, inComments }) {
  if (!adds && !takesOut) return true;
  if (isLedgerOrBudget(path)) return isLoosened(path);
  const has = (lines, patterns) =>
    lines.some(
      (line) =>
        (inComments === true || !isCommentLine(line)) &&
        patterns.some((pattern) => pattern.test(line)),
    );
  const ofWhatGoes = takesOut === true ? adds : takesOut;
  return has(added(path), patternsOf(adds)) || has(removed(path), patternsOf(ofWhatGoes));
}

/** What `isIn` has worked out about each glob so far. */
const known = new Map();

/** The plain text a glob starts and ends with, and its answer for each path that was held against it. */
function whatIsKnownOf(glob) {
  if (!known.has(glob)) {
    const [start] = glob.split(/[*?{[(!@+]/, 1);
    const [end] = /[^*?}\])/]*$/.exec(glob);
    known.set(glob, { start, end, answers: new Map() });
  }
  return known.get(glob);
}

/**
 * Whether one of `globs` matches `path`. `matchesGlob` compiles the glob on every
 * call, so the plain text at its ends is compared first, and no path is held
 * against the same glob twice: questions share most of theirs.
 */
export function isIn(globs, path) {
  return globs.some((glob) => {
    const { start, end, answers } = whatIsKnownOf(glob);
    if (!path.startsWith(start) || !path.endsWith(end)) return false;
    if (!answers.has(path)) answers.set(path, matchesGlob(path, glob));
    return answers.get(path);
  });
}

/**
 * Whether a path is in one of `globs`, for a sorted list of paths: neighbours
 * are mostly in the same one, so the last that matched is tried first.
 */
function isInAny(globs) {
  const different = [...new Set(globs)];
  let last = [];
  return (path) => {
    if (isIn(last, path)) return true;
    const found = different.find((glob) => isIn([glob], path));
    if (found) last = [found];
    return found !== undefined;
  };
}

/** The record for `name`: its entries, each `{ fingerprint, at, … }`. */
function entriesOf(root, name) {
  try {
    return JSON.parse(readFileSync(join(root, CHECKS[name].record), 'utf8')).entries ?? [];
  } catch {
    return [];
  }
}

/**
 * The fingerprints the record for `name` answers here. One whose review left
 * something of the change out answers on the branch it was made on (`onlyOn`)
 * and on no other.
 */
export function recorded(root, name) {
  const here = checkedOut(root);
  return entriesOf(root, name)
    .filter(({ onlyOn = here }) => onlyOn === here)
    .map((e) => e.fingerprint);
}

/**
 * Records `entry` as answering the branch's change to `name`'s paths, the
 * one in `options.change` when the caller already has it (taken before the
 * work it vouches for), else the change now. What this branch recorded for an
 * older change is dropped: it answers code that is no longer there. What other
 * branches recorded stays, for whoever goes back to one. Returns the change, or
 * null when there is none.
 */
export function record(root, name, entry, { change: given, ...options } = {}) {
  const change = given === undefined ? changeFor(root, name, options) : given;
  if (!change) return null;
  const path = join(root, CHECKS[name].record);
  mkdirSync(dirname(path), { recursive: true });
  const branch = checkedOut(root);
  const isOutdated = (e) =>
    e.fingerprint !== change.fingerprint && (e.branch ?? branch) === branch;
  const entries = [
    ...entriesOf(root, name).filter((e) => !isOutdated(e)),
    { ...entry, branch, at: new Date().toISOString(), fingerprint: change.fingerprint },
  ];
  writeFileSync(path, `${JSON.stringify({ entries }, null, 2)}\n`);
  return change;
}

/**
 * What the branch at `root` still owes before it is published: for each check a
 * sentence that says so (`text`), and the lines that name the changed files
 * (`files`). A check that cannot be made is owed too (`isBroken`, with no files),
 * so what breaks one neither lets the branch through nor hides what the others
 * ask. Throws when there is no main.
 */
export function owed(root, options) {
  const change = branchChange(root, options);
  const out = [];
  for (const [name, check] of Object.entries(CHECKS)) {
    if (!check.applies(root)) continue;
    try {
      const demand = owedTo(root, name, change);
      if (demand) out.push(demand);
    } catch (error) {
      out.push({
        name,
        isBroken: true,
        text: `Whether the branch has been checked ${check.title} cannot be told: ${error.message}. Mend that (the check is in \`.agents/hooks/verification.mjs\`), then publish it.`,
      });
    }
  }
  return out;
}

/** What a check asks for that nothing answers, or null. */
function owedTo(root, name, change) {
  const files = filesFor(root, name, change);
  if (files.length === 0) return null;
  // The fingerprint is the slow part, and with nothing recorded nobody compares it.
  const answers = recorded(root, name);
  if (answers.length > 0 && answers.includes(fingerprintFor(root, name, change, files))) return null;
  const text = `The branch has not been checked ${CHECKS[name].title} as it is now.`;
  const changed = `Changed files: ${listed(root, files)}.`;
  const untracked = new Set(change.untracked);
  const unknown = files.filter((path) => untracked.has(path));
  if (unknown.length === 0) return { name, text, files: changed };
  // A log that a server goes on writing to would hold up every push, and nobody would see why.
  const stray = `Not in git yet: ${listed(root, unknown)}. Add what is part of the change, and delete or ignore the rest.`;
  return { name, text, files: `${changed}\n${stray}` };
}

/** The first files by name, the deleted ones last, and how many more there are. */
export function listed(root, files) {
  const isThere = (path) => existsSync(join(root, path));
  const inOrder = [...files.filter(isThere), ...files.filter((path) => !isThere(path))];
  const more = files.length > MOST_FILES_NAMED ? ` and ${files.length - MOST_FILES_NAMED} more` : '';
  return `${inOrder.slice(0, MOST_FILES_NAMED).join(', ')}${more}`;
}

let recording = false;
/**
 * Called by an eval before it loads what it evaluates: the branch's agentic
 * change is fingerprinted now, and when the process exits 0 with the code
 * still the same, the eval is recorded as having checked it. An edit made
 * while the eval ran is not vouched for. `scripts/evals/bot-turn.ts` calls it
 * as it loads, for every eval on it, and `scripts/evals/support/api-eval.mjs` for
 * those that ask a running API, unless it grades a saved report.
 */
export function startEvalRecording(root, name) {
  if (recording) return;
  recording = true;
  let before;
  try {
    before = changeFor(root, 'evals');
  } catch {
    return; // No main to compare against: nothing for the guard to read.
  }
  if (!before) return;
  process.on('exit', (code) => {
    if (code !== 0) return;
    let now = null;
    try {
      now = changeFor(root, 'evals', { fetch: false });
    } catch {}
    if (now?.fingerprint !== before.fingerprint) {
      console.log('Not recorded in .evals/passed.json: the agentic code changed while the eval ran; run it again.');
      return;
    }
    record(root, 'evals', { eval: name, args: process.argv.slice(2).join(' ') }, { change: before });
    console.log(`Recorded in .evals/passed.json for ${before.files.length} changed agentic files.`);
  });
}
