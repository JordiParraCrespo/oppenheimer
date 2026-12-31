// The patches of the ticket evals, which `--reference` and `--control` lay without a model. They
// had stopped applying in one eval, and nothing said so. Each runs in a repository of its own, where
// the commands of the repository answer nothing.
//   node --test scripts/evals/support/patches.test.mjs
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { ROOT } from '../../lib/checkout.mjs';
import { evalRepository } from './repository.mjs';

const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim();
const EVALS = 'scripts/evals';

/** What each case of an eval says, by its name. */
function answersOf(t, name, mode, { files = {} } = {}) {
  const folder = `${EVALS}/${name}`;
  const { root, write, env } = evalRepository(t, {
    paths: [folder],
    commands: { pnpm: 'exit 0' },
  });
  // It has no commit, and finds those of ours.
  const objects = git('rev-parse', '--path-format=absolute', '--git-path', 'objects');
  write('.git/objects/info/alternates', objects);
  for (const [path, text] of Object.entries(files)) write(path, text);
  const ran = spawnSync(process.execPath, [join(root, folder, 'run.mjs'), mode], {
    encoding: 'utf8',
    env,
  });
  const [, report] = /^Report: (.+)$/m.exec(ran.stdout) ?? assert.fail(ran.stderr);
  const { results } = JSON.parse(readFileSync(report, 'utf8'));
  const patches = readdirSync(join(ROOT, folder, mode === '--control' ? 'controls' : 'reference'));
  assert.deepEqual(results.map(({ caseId }) => `${caseId}.patch`).sort(), patches.sort());
  return Object.fromEntries(results.map(({ caseId, checks }) => [caseId, checks]));
}

/** Where a shallow clone ends, a commit has no parents, and only that clone can read it. */
function skipOf(name) {
  const { patchRef } = JSON.parse(readFileSync(join(ROOT, EVALS, name, 'tasks.json'), 'utf8'));
  const { status } = spawnSync('git', ['cat-file', '-e', `${patchRef}~1`], { cwd: ROOT });
  return {
    patchRef,
    skip: status !== 0 && 'this clone does not go back to the commit of the patches',
  };
}

const queryKeys = skipOf('query-keys');
for (const mode of ['--reference', '--control'])
  test(`query-keys ${mode}: each patch applies`, { skip: queryKeys.skip }, (t) => {
    for (const [id, checks] of Object.entries(answersOf(t, 'query-keys', mode)))
      assert.deepEqual(
        checks.filter(({ answer }) => answer === 'unsure'),
        [],
        id,
      );
  });

const flags = skipOf('feature-flags');
/** It says on which day it was asked. The report keeps what a check says only where it fails. */
const SCRIPT = {
  'scripts/checks/repo/feature-flags.mjs':
    'process.stdout.write(process.env.FLAGS_TODAY); process.exitCode = 1;',
};

test('feature-flags --reference: right on the day of its commit', { skip: flags.skip }, (t) => {
  const day = git('log', '-1', '--format=%cs', flags.patchRef);
  const answers = answersOf(t, 'feature-flags', '--reference', { files: SCRIPT });
  for (const [id, checks] of Object.entries(answers)) {
    const missed = checks.filter(({ answer }) => answer !== 'right');
    assert.deepEqual(
      missed,
      [{ name: 'checks: pnpm check:flags passes', answer: 'wrong', why: day }],
      id,
    );
  }
});

/** Here nothing builds. */
const BREAK_A_BUILD = ['host-copy-id.bad-kind', 'session-rename-rollout.broken'];
/** What each of the others does wrong. */
const LAUNCHED_ON = 'default: every new boolean flag defaults to true';
const CAUGHT_BY = {
  'host-copy-id.default-off': LAUNCHED_ON,
  'host-timeline-beta.default-off': LAUNCHED_ON,
  'session-rename-rollout.default-off': LAUNCHED_ON,
  'host-copy-id.no-flag': 'catalog: adds a feature flag',
  'host-timeline-beta.on-the-wire': 'reads: the new flag is on the wire only if the console reads',
  'host-timeline-beta.unread': 'reads: the API reads the new flag',
  'session-rename-rollout.console-unread': 'reads: the console reads the new flag',
  'session-rename-rollout.existing-off': "existing: leaves existing flags' defaults alone",
};

test('feature-flags --control: each fails its own check', { skip: flags.skip }, (t) => {
  const answers = answersOf(t, 'feature-flags', '--control', { files: SCRIPT });
  const unseen = Object.keys(answers).filter((id) => !(id in CAUGHT_BY));
  assert.deepEqual(unseen, BREAK_A_BUILD);
  for (const [id, caught] of Object.entries(CAUGHT_BY)) {
    const [{ why }] = answers[id];
    const others = Object.values(CAUGHT_BY).filter((each) => each !== caught);
    assert.ok(why.includes(caught), `${id}: ${why}`);
    if (id !== 'host-copy-id.no-flag')
      assert.deepEqual(
        others.filter((each) => why.includes(each)),
        [],
        id,
      );
  }
});
