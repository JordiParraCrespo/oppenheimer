// `pnpm ci:local` up to the first job: how it is called, and what it is checked
// against. It runs in a small repository with no `origin` to fetch from and no
// packages, so that no case here can start the pipeline.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, afterEach, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const REPO = fileURLToPath(new URL('../..', import.meta.url));

const root = mkdtempSync(join(tmpdir(), 'ci-local-'));
after(() => rmSync(root, { recursive: true, force: true }));
const git = (...args) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: root });
for (const folder of ['scripts/ci', '.agents/hooks']) {
  cpSync(join(REPO, folder), join(root, folder), { recursive: true });
}
git('init', '--quiet', '--initial-branch=main');
git('add', '.');
git('commit', '--quiet', '--message=init');
git('update-ref', 'refs/remotes/origin/main', 'HEAD');

const ciLocal = (...args) => {
  const command = [join(root, 'scripts/ci/local.mjs'), ...args];
  const { status, stdout, stderr } = spawnSync(process.execPath, command, {
    cwd: root,
    encoding: 'utf8',
    // A run that fails as it selects leaves its folder there, and this one is removed at the end.
    env: { ...process.env, TMPDIR: join(root, '.git') },
  });
  return { status, stdout, said: stderr.trim().split('\n') };
};

const NOT_FETCHED = 'ci:local: `origin/main` could not be fetched';
const uncommitted = join(root, 'work.txt');
afterEach(() => rmSync(uncommitted, { force: true }));

test('asked for help, or called with a flag it does not know, it says how it is called', () => {
  const help = ciLocal('--help');
  assert.equal(help.status, 0);
  assert.match(help.stdout, /^pnpm ci:local --dirty /m);
  assert.deepEqual(ciLocal('--drity'), {
    status: 2,
    stdout: '',
    said: ["Unknown option '--drity'", '', ...help.stdout.trim().split('\n')],
  });
});

test('a flag counts after the `--` that pnpm hands on', () => {
  writeFileSync(uncommitted, '');
  assert.match(ciLocal().said[0], /commit your changes first/);
  assert.ok(ciLocal('--', '--dirty').said.at(-1).startsWith(NOT_FETCHED));
});

test('a base that cannot be fetched ends the run, and the copy that is here is offered by name', () => {
  const { status, said } = ciLocal();
  assert.equal(status, 2);
  // Git's own words come first.
  assert.ok(said.length > 1, said.join('\n'));
  assert.ok(said.at(-1).startsWith(NOT_FETCHED), said.join('\n'));
  assert.match(said.at(-1), /`--base refs\/remotes\/origin\/main`/);
});

test('a base that was never fetched is not offered', () => {
  const { status, said } = ciLocal('--base', 'origin/gone');
  assert.equal(status, 2);
  assert.match(said.at(-1), /^ci:local: `origin\/gone` could not be fetched: .*another base/);
  assert.doesNotMatch(said.at(-1), /refs\/remotes/);
});

test('a base that names nothing here ends the run, with how a branch of origin is named', () => {
  // Git takes any forty digits for the id of a commit, whether it is here or not.
  for (const base of ['gone', 'f'.repeat(40)]) {
    assert.deepEqual(ciLocal('--base', base), {
      status: 2,
      stdout: '',
      said: [
        `ci:local: there is no branch or commit \`${base}\` here. For a branch of \`origin\`: \`--base origin/<branch>\`.`,
      ],
    });
  }
  // The next step looks for the packages.
  const { said } = ciLocal('--base', 'refs/remotes/origin/main');
  assert.doesNotMatch(said.join('\n'), /^ci:local:/m);
});

// Regression: in a shallow clone the run ended in a stack trace of the next script.
test('a base that shares no commit with the branch ends the run, with how to fetch the rest', () => {
  const base = 'refs/remotes/origin/main';
  git('checkout', '--quiet', '--orphan', 'shares-nothing');
  git('commit', '--quiet', '--message=init again');
  assert.deepEqual(ciLocal('--base', base), {
    status: 2,
    stdout: '',
    said: [
      `ci:local: no commit is here that \`${base}\` and this branch both have. In a shallow clone, fetch the rest of it: git fetch --unshallow`,
    ],
  });
  git('checkout', '--quiet', 'main');
});

// What breaks this: the scheduled run on `main` ends before its first job.
test('a run of everything looks for no base', () => {
  assert.doesNotMatch(ciLocal('--all').said.join('\n'), /^ci:local:/m);
});
