/**
 * A question that no file or no line can raise is never asked, and nobody is
 * told. A folder that is renamed anywhere does that, so `pnpm check:practices`
 * runs this on every branch.
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { git, textOf } from '../../.agents/hooks/branch.mjs';
import { isIn, questionsIn, raisedBy } from '../../.agents/hooks/verification.mjs';
import { NO_MODULES } from '../../packages/tsconfig/depcruise/api-modules.cjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const QUESTIONS = questionsIn(ROOT);
// From the end, which saves a second: the globs of the console are otherwise compared with every
// file of the API first.
const FILES = git(ROOT, 'ls-files', '--cached', '--others', '--exclude-standard', '-z')
  .split('\0')
  .filter(Boolean)
  .reverse();

/** What a line has to match, one that is new or one that goes. */
const patternsOf = ({ adds = [], takesOut = [] }) =>
  [adds, takesOut === true ? [] : takesOut].flat();

/** A glob once for each choice in its braces: `{a,b}/*.ts` as `a/*.ts` and as `b/*.ts`. */
function choicesIn(glob) {
  assert.doesNotMatch(glob, /\{[^}]*\{/, 'braces in braces: write two globs');
  const each = [...glob.matchAll(/\{([^}]*)\}/g)].flatMap(({ 0: braces, 1: choices, index }) =>
    choices
      .split(',')
      .map((choice) => glob.slice(0, index) + choice + glob.slice(index + braces.length)),
  );
  return each.length > 0 ? each : [glob];
}

/** A folder that a feature of the phone may have (`apps/mobile/ARCHITECTURE.md`) and none has yet. */
const NONE_YET = 'apps/mobile/features/*/dialogs/';
/** A release takes out every changeset that waits for it, and leaves the folder's README. */
const CHANGESETS = '.changeset/';
/** An agent under test runs this too, without the evals (`scripts/evals/support/hide-evals.mjs`). */
const EVALS = 'scripts/evals/';
const MAY_BE_MISSING = [NONE_YET, CHANGESETS, ...(existsSync(join(ROOT, EVALS)) ? [] : [EVALS])];

// Regression: a folder is renamed and the questions about it are never asked again, or one half
// of `{web,mobile}` was never there and the other half hides it.
test('each question is about files that are there, by every glob it names and each choice in it', () => {
  const globs = new Set(QUESTIONS.flatMap(({ paths }) => paths.flatMap(choicesIn)));
  const hasToBeThere = (glob) => !MAY_BE_MISSING.some((folder) => glob.startsWith(folder));
  assert.deepEqual(
    [...globs].filter(hasToBeThere).filter((glob) => !FILES.some((path) => isIn([glob], path))),
    [],
  );
});

/** What an app is written in, in whichever folder. The gallery and the docs site show what others wrote. */
const OF_AN_APP = /^apps\/(?!(docs|web-showcase)\/)[^/]+\/.+\.(ts|tsx|astro|vue|svelte|go)$/;
/** Its tests, what a tool wrote, types alone, and at the top of its folder the settings of its tools. */
const NOT_READ =
  /\.(spec|spec-support|gen|d)\.\w+$|_test\.go$|\/(__tests__|playwright)\/|^apps\/[^/]+\/[^/]+$/;
/** What every change to code is asked, in whichever app. */
const ASKED_OF_ALL_CODE = [
  'change-does-what-was-asked',
  'decision-is-in-its-note',
  'each-line-has-a-spec-that-needs-it',
  'file-reads-once',
  'helper-was-searched-for',
  'line-that-went-is-not-missed',
  'nothing-still-says-the-old-thing',
];

// Regression: `apps/landing` came with thirty files, and a change to one of them was asked nothing.
test('a change in an app that is new is asked what every change is asked', () => {
  const written = FILES.filter((path) => OF_AN_APP.test(path) && !NOT_READ.test(path));
  assert.ok(written.length > 0);
  for (const id of ASKED_OF_ALL_CODE) {
    const { paths } = QUESTIONS.find((question) => question.id === id);
    assert.deepEqual(
      written.filter((path) => !isIn(paths, path)),
      [],
      `${id} is not asked about these. A new app, or a new folder in one, goes into the \`paths\` of all ${ASKED_OF_ALL_CODE.length} in scripts/practices/questions/change.json`,
    );
  }
});

/** Files of a module by a pattern that looks in its own folders alone: `src/hosts/domain/*.ts`. */
const IN_ITS_OWN_FOLDERS = new RegExp(
  `^apps/api/src/(?!\\*\\*/|(?:${NO_MODULES.join('|')})/)[^/]+/(?!\\*\\*/).*\\*`,
);

// Regression: tools of the bots moved into a module inside theirs, and nine questions about tools were
// no longer asked. The one before it still found the others, so nothing said so.
test('a question on files of a module is about the modules inside it as well', () => {
  const globs = QUESTIONS.flatMap(({ id, paths }) => paths.map((glob) => ({ id, glob })));
  assert.deepEqual(
    globs.filter(({ glob }) => IN_ITS_OWN_FOLDERS.test(glob)),
    [],
  );
});

/**
 * As much as one theme needs. What a pattern leaves out, `(?!…)`, is not counted: a list of
 * patterns finds what any of them does, so only the rest can be split.
 */
const LONGEST_PATTERN = 100;
const LEAVES_OUT = /\(\?<?!([^()]|\([^()]*\))*\)/g;

// Regression: five authors each added a spelling to one string of 1,900 characters. No diff showed
// which, and some were in it twice.
test('each pattern of a question is short enough that a diff shows what was added to it', () => {
  const isTooLong = (pattern) => pattern.replace(LEAVES_OUT, '').length > LONGEST_PATTERN;
  assert.deepEqual(
    QUESTIONS.filter((question) => patternsOf(question).some(isTooLong)).map(({ id }) => id),
    [],
    `a pattern over ${LONGEST_PATTERN} characters: write a list, one theme to a string`,
  );
});

/** In words. A reviewer answers fifteen of these, and does all of what a short one asks for. */
const LONGEST_ASK = 100;

// Regression: each hole that was found added a sentence, and four asks had grown to 120 words and
// more, with ten things to look for in one.
test('each question asks for no more than a reviewer does', () => {
  const isTooLong = ({ ask }) => ask.trim().split(/\s+/).length > LONGEST_ASK;
  assert.deepEqual(
    QUESTIONS.filter(isTooLong).map(({ id }) => id),
    [],
    `an \`ask\` over ${LONGEST_ASK} words: join what leads to the same lines, leave out what a check answers, or write a second question`,
  );
});

/** For the patterns that match no line of the repository, or one alone, which the next branch may take out. */
const MADE_UP = {
  'amount-is-rounded-once': ['  monthlyBudget: number;'],
  'catalog-has-no-row-for-it': [
    '<Badge variant="secondary">{name}</Badge>',
    '<Link to="/hosts" className="rounded-md border px-3">',
  ],
  'claim-is-given-back': ['    this.running += 1;'],
  'design-notes-still-hold': ["  backgroundColor: '#0d1117',"],
  'failed-send-keeps-the-text': ['  void send(draft);'],
  'form-refuses-as-the-api-does': ["  name: z.string().min(1, 'Give it a name'),"],
  'go-error-reaches-the-caller': ['\t\thttp.Error(w, err.Error(), http.StatusNotFound)'],
  'matched-by-id': ['    const { name } = error;'],
  'next-vendor-is-one-class': [
    "    if ('groq' === provider.id) return null;",
    "      case 'deepseek':",
  ],
  'no-text-outside-the-catalogs': ['<span>{count} hosts online</span>'],
  'older-answer-changes-nothing': [
    '  const timer = setTimeout(() => rename.mutate(draft), SAVE_AFTER_MS);',
  ],
  'outside-data-is-parsed-once': [
    "import type { PairHostRequestDto } from './pair-host.request.dto';",
  ],
  'provider-falls-back-by-the-rule': [
    '    for (const provider of this.providers) {',
    '    const text = await this.groq.transcribe(audio);',
  ],
  'refusal-says-why-and-what-next': ["  const canEdit = permissions.includes('hosts:write');"],
  'secret-stays-inside': [
    '      `ALTER TABLE "host" ADD COLUMN "code" TEXT`,',
    '        "code" VARCHAR(64),',
  ],
  'shell-draws-the-frame': ['<header className="sticky top-0">'],
};

const texts = new Map();
/** The lines of a file, which is read once for all the questions about it. */
function linesOf(path) {
  if (!texts.has(path)) texts.set(path, (textOf(join(ROOT, path)) ?? '').split('\n'));
  return texts.get(path);
}

/** Whether a file raises a question when all its lines are `added` or `removed`, and those made up with them. */
function isRaisedBy(path, question, side) {
  const lines = () => [...(MADE_UP[question.id] ?? []), ...linesOf(path)];
  const nothing = { added: () => [], removed: () => [], isLoosened: () => false };
  return raisedBy({ ...nothing, [side]: lines, paths: [path] }, [question]).length > 0;
}

/** The patterns of a question that match no line, in any file that it is about. */
function unmatchedOf(question) {
  const { paths } = question;
  let left = patternsOf(question);
  for (const path of FILES) {
    if (left.length === 0) break;
    // The globs take the time, so a file is held against them once for all the patterns.
    if (!isIn(paths, path)) continue;
    left = left.filter((pattern) => !isRaisedBy(path, { ...question, adds: pattern }, 'added'));
  }
  return left;
}

// Regression: `@Column` was looked for in files that hold no column, and a pattern that matched nothing
// did not show beside the others in its list.
test('each pattern of a question is matched by a line in a file that it is about', () => {
  assert.deepEqual(
    QUESTIONS.flatMap((question) => unmatchedOf(question).map((adds) => `${question.id}: ${adds}`)),
    [],
    'a pattern that no line matches: mend it, or, where nobody has written such a line yet, put one in MADE_UP',
  );
});

/** The questions with `takesOut`: each is about a rule that taking a line out breaks too. */
const ABOUT_WHAT_GOES = [
  'bulk-action-takes-what-is-seen',
  'edit-sends-only-what-was-changed',
  'effect-joins-something-outside-react',
  'failed-send-keeps-the-text',
  'flag-closes-the-route-too',
  'form-refuses-as-the-api-does',
  'keyboard-does-what-the-pointer-does',
  'layout-holds-long-many-and-narrow',
  'line-that-went-is-not-missed',
  'linter-asks-as-much-as-before',
  'nothing-matched-has-a-way-out',
  'old-data-and-jobs-still-load',
  'older-answer-changes-nothing',
  'open-screens-hear-of-it',
  'phone-starts-and-signs-in',
  'placeholder-is-the-shape-that-lands',
  'press-is-answered-and-can-be-undone',
  'refusal-says-why-and-what-next',
  'shell-draws-the-frame',
  'state-is-told-in-words',
  'test-names-what-it-protects',
];

// Regression: the flag could go from any of these and no spec failed. Without it a branch that only
// deletes test cases is read by nobody.
test('of the questions with a pattern, a line that goes raises those about what is taken out', () => {
  const isRaisedByItsLoss = (question) => {
    // Only a line like these can raise it, so one file tells for all. To ask each takes half a minute.
    const path = FILES.find((file) =>
      isRaisedBy(file, question, question.adds ? 'added' : 'removed'),
    );
    return isRaisedBy(path, question, 'removed');
  };
  const isOtherwise = (question) =>
    isRaisedByItsLoss(question) !== ABOUT_WHAT_GOES.includes(question.id);
  const byTheirLines = QUESTIONS.filter(({ adds, takesOut }) => adds ?? takesOut);
  assert.deepEqual(
    byTheirLines.filter(isOtherwise).map(({ id }) => id),
    [],
    'raised by a line that goes and not in ABOUT_WHAT_GOES, or in it and not raised',
  );
});
