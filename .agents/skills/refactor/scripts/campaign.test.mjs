import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('./campaign.mjs', import.meta.url));
test('dispatch reserves uncertain starts, caps capacity and unlocks dependencies on a matching merge', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'campaign-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd, stdio: 'ignore' });
  git('init', '-b', 'main');
  git(
    '-c',
    'user.name=fixture',
    '-c',
    'user.email=test@example.com',
    'commit',
    '--allow-empty',
    '-m',
    'test',
  );
  git('update-ref', 'refs/remotes/origin/api-arch-refactor', 'HEAD');
  const bin = join(cwd, 'bin');
  mkdirSync(bin);
  const fake = (name, text) =>
    writeFileSync(join(bin, name), '#!/bin/sh\n' + text, { mode: 0o755 });
  const mockMerge = (target) =>
    fake(
      'gh',
      `echo '{"state":"MERGED","baseRefName":"${target}","title":"REF-003 test","files":[{"path":"apps/api/src/tasks/a.ts"}],"mergeCommit":{"oid":"abc"},"url":"test-pr"}'`,
    );
  fake('script', 'echo https://claude.ai/code/session_test');
  const realGit = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
  fake(
    'git',
    `case "$1" in
 remote) echo git@github.com:JordiParraCrespo/oppenheimer.git;;
 fetch) "${realGit}" rev-parse HEAD >.git/FETCH_HEAD;;
 *) exec "${realGit}" "$@";;
 esac`,
  );
  mkdirSync(join(cwd, 'scripts'));
  mkdirSync(join(cwd, 'references'));
  const fixture = join(cwd, 'scripts/campaign.mjs');
  copyFileSync(cli, fixture);
  copyFileSync(
    new URL('../references/brief.md', import.meta.url),
    join(cwd, 'references/brief.md'),
  );
  const jobs = JSON.parse(
    readFileSync(new URL('../references/work.json', import.meta.url), 'utf8'),
  );
  const extraJobs = Array.from({ length: 17 }, (_, index) => ({
    id: 'REF-' + (800 + index),
    title: 'Independent fixture ' + index,
    task: 'Offline capacity test',
    scope: 'fixtures/' + index + '/',
  }));
  const shared = { ...extraJobs[0], id: 'REF-820', also: ['shared/a.ts', 'owned/sub/'] };
  const collisions = ['shared/', 'owned/', 'owned/sub/a/', 'shared/a.ts'].map((path, index) => ({
    ...extraJobs[1],
    id: 'REF-' + (821 + index),
    also: [path],
  }));
  const candidates = [...jobs, ...extraJobs, shared, ...collisions];
  const manifest = join(cwd, 'references/work.json');
  writeFileSync(manifest, JSON.stringify(candidates));
  const run = (...args) =>
    spawnSync(process.execPath, [fixture, ...args], {
      cwd,
      encoding: 'utf8',
      env: { ...process.env, PATH: bin + ':' + process.env.PATH },
    });
  assert.match(run('preview', 'REF-001').stdout, /Stable user pages/);
  assert.match(run('preview', 'REF-001').stdout, /Base origin\/api-arch-refactor /);
  assert.match(run('launch', 'REF-003').stderr, /api-arch-refactor checkout/);
  git('switch', '-c', 'api-arch-refactor');
  assert.notEqual(run('launch', 'REF-015').status, 0);
  assert.match(run('reserve', 'REF-820').stdout, /Owner path shared\/a\.ts/);
  for (const job of collisions) assert.match(run('reserve', job.id).stderr, /overlap with REF-820/);
  rmSync(join(cwd, '.git/refactor/REF-820.json'));
  writeFileSync(manifest, JSON.stringify([...jobs, { ...shared, also: ['../escape/'] }]));
  assert.match(run('status').stderr, /Invalid job REF-820/);
  writeFileSync(manifest, JSON.stringify(candidates));
  assert.equal(run('launch', 'REF-003').status, 0);
  assert.notEqual(run('launch', 'REF-003').status, 0);
  assert.match(run('launch', 'REF-007').stderr, /waiting for/);
  mockMerge('main');
  assert.notEqual(run('merged', 'REF-003', '12').status, 0);
  assert.match(run('launch', 'REF-007').stderr, /waiting for/);
  mockMerge('api-arch-refactor');
  assert.notEqual(run('merged', 'REF-001', '12').status, 0);
  assert.equal(run('merged', 'REF-003', '12').status, 0);
  assert.equal(run('launch', 'REF-007').status, 0);
  assert.match(run('reserve', 'REF-001').stdout, /PR against api-arch-refactor/);
  assert.match(run('launch', 'REF-001').stderr, /Already recorded/);
  for (const [question, message] of [
    ['Yes, I trust this folder', /Folder trust prompt/],
    ['Yes, send my settings', /Cloud settings prompt/],
  ]) {
    fake('script', 'echo "' + question + '"');
    assert.match(run('launch', 'REF-002').stderr, message);
    const receipt = join(cwd, '.git/refactor/REF-002.json');
    assert.match(readFileSync(receipt, 'utf8'), /unknown/);
    rmSync(receipt);
  }
  fake('script', 'exit 1');
  assert.notEqual(run('launch', 'REF-002').status, 0);
  assert.match(readFileSync(join(cwd, '.git/refactor/REF-002.json'), 'utf8'), /unknown/);
  for (const job of extraJobs.slice(0, 16)) {
    assert.equal(run('reserve', job.id).status, 0);
  }
  fake('script', 'echo https://claude.ai/code/session_twenty');
  assert.equal(run('launch', 'REF-816').status, 0);
  assert.match(run('launch', 'REF-005').stderr, /at capacity/);
  assert.match(run('reserve', 'REF-005').stderr, /at capacity/);
  assert.match(run('launch', 'REF-002').stderr, /Already recorded/);
});
