// Which files a branch counts as changed, and whether the tests of our tools run
// for them. The command runs in a small repository, and Turborepo is a stub there
// that knows no package: what is left are the files outside every package.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const AFFECTED = fileURLToPath(new URL('./affected.mjs', import.meta.url));

const root = mkdtempSync(join(tmpdir(), 'ci-affected-'));
after(() => rmSync(root, { recursive: true, force: true }));
const run = (command, args, env = {}) =>
  execFileSync(command, args, { cwd: root, encoding: 'utf8', env: { ...process.env, ...env } });
const git = (...args) => run('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args]);
const write = (path, text) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
};

const affected = (args = ['--base', 'main'], output = '') =>
  run(process.execPath, [AFFECTED, ...args], {
    PATH: [join(root, 'node_modules/.bin'), process.env.PATH].join(delimiter),
    GITHUB_BASE_REF: '',
    GITHUB_OUTPUT: output,
    GITHUB_STEP_SUMMARY: '',
  });

/** What `affected.mjs` hands to `local.mjs` about the tests of our tools. */
const toolTests = (args) => {
  const output = join(root, 'node_modules/output');
  writeFileSync(output, '');
  affected(args, output);
  return /^tool_tests=(.*)$/m.exec(readFileSync(output, 'utf8'))[1];
};

const TURBO = '#!/bin/sh\necho \'{"packages":{"items":[]}}\'\n';

write('node_modules/.bin/pnpm', TURBO);
chmodSync(join(root, 'node_modules/.bin/pnpm'), 0o755);
write('.gitignore', 'node_modules\n');
write('scripts/ci/plan.mjs', 'one\ntwo\nthree\n');
write('docs/README.md', 'The documents.\n');
git('init', '--quiet', '--initial-branch=main');
git('add', '.');
git('commit', '--quiet', '--message=init');

// Regression: git names a moved file by its new path alone, and nothing that reads the old one ran.
test('a file that moved counts at the path that it left', () => {
  git('checkout', '--quiet', '-b', 'feat');

  const everything =
    /\*\*Scope:\*\* all \(a change outside every package: scripts\/ci\/plan\.mjs\)/;
  git('mv', 'scripts/ci/plan.mjs', 'docs/plan.mjs');
  assert.match(affected(['--base', 'main', '--dirty']), everything);
  git('commit', '--quiet', '--message=move');
  assert.match(affected(), everything);
});

// Regression: a branch that changed a workflow waited for the tests of tools that read none.
test('the tests of the tools are left out for a workflow, and neither for a script that they load nor without a base', () => {
  const SKIPPED = /\*\*Tests of our tools:\*\* skipped/;
  git('checkout', '--quiet', '-b', 'workflow', 'main');
  write('.github/workflows/ci.yml', 'name: CI\n');
  git('add', '.');
  git('commit', '--quiet', '--message=workflow');
  assert.equal(toolTests(), 'false');
  assert.match(affected(), SKIPPED);
  assert.equal(toolTests([]), 'true', 'the scheduled run on main');
  write('scripts/lib/check.mjs', 'one\n');
  git('add', '.');
  git('commit', '--quiet', '--message=check');
  assert.equal(toolTests(), 'true');
  assert.doesNotMatch(affected(), SKIPPED);
});
