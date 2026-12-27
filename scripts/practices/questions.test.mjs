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

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const QUESTIONS = questionsIn(ROOT);
// From the end, which saves a second: the globs of the console are otherwise compared with every
// file of the API first.
const FILES = git(ROOT, 'ls-files', '--cached', '--others', '--exclude-standard', '-z')
  .split('\0')
  .filter(Boolean)
  .reverse();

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

// Regression: `@Column` was looked for in files that hold no column.
test('each question is raised by a line that is in the repository', () => {
  const linesOf = (path) => (textOf(join(ROOT, path)) ?? '').split('\n');
  const isRaisedBy = (path, question) =>
    raisedBy({ paths: [path], added: linesOf, isLoosened: () => false }, [question]).length > 0;
  assert.deepEqual(
    QUESTIONS.filter((question) => !FILES.some((path) => isRaisedBy(path, question))).map(
      ({ id, adds }) => `${id}: ${adds}`,
    ),
    [],
  );
});
