/**
 * An agent under test works in a checkout without the evals, and the practices run there at the end
 * of its task. Here the real command runs in a small repository whose ledgers count eval files.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { devNull } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { checkout, ROOT } from '../../review/practice-review/review-harness.mjs';
import { hideEvals } from './hide-evals.mjs';

/** As on a machine where git has no name for whoever commits. */
process.env.GIT_CONFIG_GLOBAL = devNull;

const ANSWERS = 'scripts/evals/one/run.mjs';
/** `pnpm check:practices` runs it too, and the questions name the evals among other files. */
const QUESTIONS_TEST = 'scripts/practices/questions.test.mjs';

/** Those that the test above looks for by their names. */
const ASKED_OF_EVERY_APP = [
  'change-does-what-was-asked',
  'decision-is-in-its-note',
  'each-line-has-a-spec-that-needs-it',
  'file-reads-once',
  'helper-was-searched-for',
  'line-that-went-is-not-missed',
  'nothing-still-says-the-old-thing',
];

/** A practice against `debugger` in the files whose path matches. */
const noDebuggerIn = (paths) => `export default {
  rule: 'README.md#Rules', fix: 'Take it out.', reads: (path) => ${paths}.test(path),
  on: { DebuggerStatement: (node, file) => file.hit(node, 'a debugger statement') },
};`;

// Regression: the agent was stopped at the end of its task for files that it had never seen.
test('the practices hold in a checkout without the evals, and nothing of the evals is in its diff', () => {
  const { root, git, write } = checkout({
    [ANSWERS]: 'debugger;\n',
    '.claude/settings.json': '{}',
    'src/a.mjs': 'debugger;\n',
    'scripts/practices/code/everywhere.mjs': noDebuggerIn(/^(src|scripts\/evals)\//),
    'scripts/practices/code/everywhere.ledger.json': JSON.stringify({
      [ANSWERS]: 1,
      'src/a.mjs': 1,
    }),
    'scripts/practices/code/in-evals.mjs': noDebuggerIn(/^scripts\/evals\//),
    'scripts/practices/code/in-evals.ledger.json': JSON.stringify({ [ANSWERS]: 1 }),
    'apps/one/src/a.ts': '',
    'scripts/practices/questions/code.json': JSON.stringify(
      ASKED_OF_EVERY_APP.map((id) => ({
        id,
        rule: 'README.md#Rules',
        paths: ['{src,scripts/evals/*}/*.mjs', 'apps/one/src/*.ts'],
        ask: 'Why?',
      })),
    ),
    [QUESTIONS_TEST]: readFileSync(join(ROOT, QUESTIONS_TEST), 'utf8'),
  });
  const assertPasses = (...command) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, command, {
      cwd: root,
      encoding: 'utf8',
      // With it, a test file answers in a format that only the runner reads.
      env: { ...process.env, NODE_TEST_CONTEXT: undefined },
    });
    assert.equal(status, 0, stdout + stderr);
  };

  // As on a machine that signs every commit and has a hook check it.
  git('config', 'commit.gpgsign', 'true');
  git('config', 'gpg.program', 'false');
  writeFileSync(join(root, '.git/hooks/pre-commit'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });

  // An eval may turn hooks off in the checkout first, which is no change of the agent's either.
  write('.claude/settings.json', '{ "hooks": {} }');

  hideEvals(root);
  assert.equal(existsSync(join(root, ANSWERS)), false);
  assertPasses('scripts/checks/repo/practices.mjs', '--changed');
  // It reads the whole tree, and writes what it finds too high in a ledger.
  assertPasses('scripts/checks/repo/practices.mjs', '--shrink');
  assertPasses(QUESTIONS_TEST);
  assert.equal(git('status', '--porcelain'), '');
});

test('the evals are hidden in a commit from before the practices too', () => {
  const { root } = checkout({ [ANSWERS]: '' });
  rmSync(join(root, 'scripts/practices'), { recursive: true });
  hideEvals(root);
  assert.equal(existsSync(join(root, ANSWERS)), false);
});

// An eval's `--ref` may name a commit from before the practices were in areas.
test('the counts of the evals go from a ledger at the root of the practices too', () => {
  const LEDGER = 'scripts/practices/everywhere.ledger.json';
  const { root } = checkout({
    [ANSWERS]: '',
    [LEDGER]: JSON.stringify({ [ANSWERS]: 1, 'src/a.mjs': 1 }),
  });
  hideEvals(root);
  assert.deepEqual(JSON.parse(readFileSync(join(root, LEDGER), 'utf8')), { 'src/a.mjs': 1 });
});
