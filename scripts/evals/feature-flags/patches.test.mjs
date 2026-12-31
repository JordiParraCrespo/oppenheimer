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
const SDK = 'packages/evals-sdk';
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
    // Compiled here: this runs before any build.
    const sdk = join(repo, 'node_modules/@oppenheimer/evals-sdk');
    cpSync(join(OURS, SDK, 'package.json'), join(sdk, 'package.json'));
    const compile = ['--project', join(OURS, SDK, 'tsconfig.json'), '--outDir', join(sdk, 'dist')];
    execFileSync(join(OURS, SDK, 'node_modules/.bin/tsc'), compile);
    writeFileSync(join(repo, 'pnpm'), '#!/bin/sh\n', { mode: 0o755 });
    // The report keeps what a check says only where it fails.
    const check = 'process.stdout.write(process.env.FLAGS_TODAY); process.exitCode = 1;';
    mkdirSync(join(repo, 'scripts/checks/repo'), { recursive: true });
    writeFileSync(join(repo, 'scripts/checks/repo/feature-flags.mjs'), check);

    const { status, stdout, stderr } = spawnSync(
      process.execPath,
      [join(repo, EVAL, 'run.mjs'), mode],
      {
        encoding: 'utf8',
        env: { ...process.env, PATH: `${repo}:${process.env.PATH}` },
      },
    );
    const [, report] = /^Report: (.+)$/m.exec(stdout) ?? assert.fail(stderr);
    const { results } = JSON.parse(readFileSync(report, 'utf8'));
    // Nothing is built here, so no patch can break a build, and the control has to say so.
    assert.equal(status, 1);
    const isSaid = stdout.includes('never failed: build: the shared package builds');
    assert.equal(isSaid, mode === '--control');
    const day = git(OURS, 'log', '-1', '--format=%cs', patchRef);
    const said = `checks: pnpm check:flags passes: ${day}`;
    const laid = results.map(({ caseId, checks }) => {
      const why = checks.map(({ name, why }) => `${name}: ${why}`).join('\n');
      return [`${caseId}.patch`, why.includes(said) ? said : why];
    });
    const patches = readdirSync(join(OURS, EVAL, folder)).map((name) => [name, said]);
    assert.deepEqual(Object.fromEntries(laid), Object.fromEntries(patches));
  });
