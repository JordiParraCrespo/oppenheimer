// What `pnpm ci:local` asks for before anything else (`push-ready.mjs`), run
// as it runs it, on a throwaway repository with an `origin/main`. What each
// guard asks for is in the guards' own tests.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { REMARK } from '../../scripts/ci/run.mjs';

const COMMAND = fileURLToPath(new URL('./push-ready.mjs', import.meta.url));

describe('what a push waits for', () => {
  const root = mkdtempSync(join(tmpdir(), 'push-ready-'));
  after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: root });
  const commit = (path) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), 'x');
    git('add', path);
    git('commit', '-q', '-m', path);
  };
  const run = (env) =>
    spawnSync(process.execPath, [COMMAND], {
      cwd: join(root, 'scripts'),
      env: {
        ...process.env,
        CLAUDE_CODE_REMOTE: 'true',
        OPPENHEIMER_SCREENSHOT_GUARD: '',
        OPPENHEIMER_VERIFY_GUARD: '',
        ...env,
      },
      encoding: 'utf8',
    });
  /** The exit code, and which of the two guards has something to say. */
  const asked = (env) => {
    const { status, stderr } = run(env);
    const guards = { screenshots: /pnpm screens/, checks: /stack\.mjs verified/ };
    return [status, ...Object.keys(guards).filter((guard) => guards[guard].test(stderr))];
  };

  git('init', '-q', '-b', 'main');
  // These turn the guards on.
  for (const path of ['scripts/stack/screens.mjs', 'scripts/stack/stack.mjs']) commit(path);
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  git('checkout', '-q', '-b', 'feature');

  it('is nothing for a branch that owes nothing', () => {
    commit('product/notes.md');
    assert.deepEqual(asked(), [0]);
    assert.equal(run().stdout, '');
  });

  it('fails with what each guard would say, but for one that is switched off', () => {
    commit('apps/web/src/hosts/screens/hosts-settings/host-list.tsx');
    assert.deepEqual(asked(), [1, 'screenshots', 'checks']);
    assert.deepEqual(asked({ OPPENHEIMER_VERIFY_GUARD: 'off' }), [1, 'screenshots']);
    assert.deepEqual(asked({ OPPENHEIMER_SCREENSHOT_GUARD: 'off' }), [1, 'checks']);
  });

  it('ends with the way on for whoever is still mending another job', () => {
    const [lastLine] = run().stderr.trimEnd().split('\n').slice(-1);
    assert.match(lastLine, /`pnpm ci:local --skip push-ready`.* not one for a pull request/);
  });

  // Regression: with a guard switched off the report of the pipeline had a plain green row.
  it('says in the report which guard is switched off, and what was not asked for', () => {
    const off = { OPPENHEIMER_VERIFY_GUARD: 'off', OPPENHEIMER_SCREENSHOT_GUARD: 'off' };
    const { status, stdout } = run(off);
    assert.equal(status, 0);
    const [screenshots, checks, ...rest] = stdout.trimEnd().split('\n');
    assert.ok(screenshots.startsWith(`${REMARK}OPPENHEIMER_SCREENSHOT_GUARD=off`), screenshots);
    assert.match(screenshots, /the screenshots/);
    assert.ok(checks.startsWith(`${REMARK}OPPENHEIMER_VERIFY_GUARD=off`), checks);
    assert.match(checks, /the review, .*the stack.*the evals/);
    assert.deepEqual(rest, []);
  });
});
