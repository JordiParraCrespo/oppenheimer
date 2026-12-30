// The patches of this eval, which `--reference` and `--control` lay without a model. Each runs in
// a repository of its own, where nothing is installed or built.
//   node --test scripts/evals/feature-flags/patches.test.mjs
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const EVAL = 'scripts/evals/feature-flags';
const OURS = fileURLToPath(new URL('../../..', import.meta.url));
const { patchRef } = JSON.parse(readFileSync(join(OURS, EVAL, 'tasks.json'), 'utf8'));
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
// Where a shallow clone ends, a commit has no parents, and only that clone can read it.
const isHere = spawnSync('git', ['cat-file', '-e', `${patchRef}~1`], { cwd: OURS }).status === 0;
const skip = !isHere && 'this clone does not go back to the commit of the patches';

for (const [mode, folder] of [
  ['--reference', 'reference'],
  ['--control', 'controls'],
])
  test(`${mode} lays each patch on its commit, and reads the flags on that day`, { skip }, (t) => {
    const repo = mkdtempSync(join(tmpdir(), 'feature-flags-'));
    t.after(() => rmSync(repo, { recursive: true, force: true }));
    // It has no commit, and finds those of ours.
    git(repo, 'init', '-q');
    const objects = git(OURS, 'rev-parse', '--path-format=absolute', '--git-path', 'objects');
    writeFileSync(join(repo, '.git/objects/info/alternates'), objects);
    for (const path of ['.agents/hooks', 'scripts/evals', 'scripts/lib'])
      cpSync(join(OURS, path), join(repo, path), { recursive: true });
    writeFileSync(join(repo, 'pnpm'), '#!/bin/sh\n', { mode: 0o755 });
    // The report keeps what a check says only where it fails.
    const check = 'process.stdout.write(process.env.FLAGS_TODAY); process.exitCode = 1;';
    mkdirSync(join(repo, 'scripts/checks/repo'), { recursive: true });
    writeFileSync(join(repo, 'scripts/checks/repo/feature-flags.mjs'), check);

    const { stderr } = spawnSync(process.execPath, [join(repo, EVAL, 'run.mjs'), mode], {
      encoding: 'utf8',
      env: { ...process.env, PATH: `${repo}:${process.env.PATH}` },
    });
    const [, report] = /report (.+)$/m.exec(stderr) ?? assert.fail(stderr);
    const { tasks } = JSON.parse(readFileSync(join(repo, report), 'utf8'));
    const laid = tasks.map(({ id, variant, error, checks }) => [
      [id, variant, 'patch'].filter(Boolean).join('.'),
      error ?? checks.find(({ group }) => group === 'checks').detail,
    ]);
    const day = git(OURS, 'log', '-1', '--format=%cs', patchRef);
    const patches = readdirSync(join(OURS, EVAL, folder)).map((name) => [name, day]);
    assert.deepEqual(Object.fromEntries(laid), Object.fromEntries(patches));
  });
