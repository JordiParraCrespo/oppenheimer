// The ways to run a ticket eval, on one of two checks in a repository of a few files, with stand-ins
// for `pnpm` and `claude`.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { evalRepository } from './repository.mjs';

const EVAL = 'scripts/evals/toy';
const RUN = `
import { check } from '@oppenheimer/evals-sdk';
import { TicketEval } from '../support/ticket-eval.mjs';
class Toy extends TicketEval {
  packages = ['toy'];
  checks(worktree, { ticket }, files) {
    const has = (word) => worktree.has(ticket) && worktree.text(ticket).includes(word);
    const extra = files.filter((file) => file !== ticket).join();
    return [check('greets', has('hello')), check('is polite', has('please')), check('no more', !extra, extra)];
  }
}
await new Toy(import.meta.dirname).start();
`;
/** It does the ticket, and leaves behind what it was asked. */
const CLAUDE = `
case "$2" in *two*) echo hello please > two;; *) echo hello please > one;; esac
pwd > "$SAID"; echo "$@" >> "$SAID"
echo '{"total_cost_usd":0.5,"num_turns":1,"result":"done"}'`;

const patchOf = (file, text) =>
  `diff --git a/${file} b/${file}\nnew file mode 100644\n--- /dev/null\n+++ b/${file}\n@@ -0,0 +1 @@\n+${text}\n`;
const changeOf = (file, from, to) =>
  `diff --git a/${file} b/${file}\n--- a/${file}\n+++ b/${file}\n@@ -1 +1 @@\n-${from}\n+${to}\n`;

function toy(t, { pnpm = 'exit 0' } = {}) {
  const { root, write, env } = evalRepository(t, {
    paths: [],
    commands: { pnpm: `echo "$@" >> "$ASKED"\n${pnpm}`, claude: CLAUDE },
  });
  const tasks = ['one', 'two'].map((id) => ({ id, prompt: `Write ${id}.` }));
  write(`${EVAL}/run.mjs`, RUN);
  write(`${EVAL}/tasks.json`, JSON.stringify({ preamble: 'Politely.', tasks }));
  write('.gitignore', 'node_modules\nreports\n');
  for (const { id } of tasks) {
    write(`${EVAL}/reference/${id}.patch`, patchOf(id, 'hello please'));
    write(`${EVAL}/controls/${id}.rude.patch`, changeOf(id, 'hello please', 'hello'));
    write(`${EVAL}/controls/${id}.mute.patch`, changeOf(id, 'hello please', 'please'));
    write(`${EVAL}/controls/${id}.more.patch`, patchOf('more', 'x'));
  }
  const as = ['-c', 'user.name=toy', '-c', 'user.email=toy@local', '-c', 'commit.gpgsign=false'];
  execFileSync('git', ['add', '.'], { cwd: root });
  execFileSync('git', [...as, 'commit', '--quiet', '--message', 'toy'], { cwd: root });
  const [asked, said] = ['asked', 'said'].map((name) => join(root, '.git', name));
  const run = (...args) => {
    rmSync(asked, { force: true });
    const { status, stdout, stderr } = spawnSync(
      process.execPath,
      ['--no-warnings', join(root, EVAL, 'run.mjs'), ...args],
      { encoding: 'utf8', env: { ...env, ASKED: asked, SAID: said } },
    );
    const worktrees = execFileSync('git', ['worktree', 'list'], { cwd: root, encoding: 'utf8' });
    return { status, stdout, stderr, worktrees: worktrees.trim().split('\n').slice(1) };
  };
  return { root, run, askedOf: () => readFileSync(asked, 'utf8').trim().split('\n'), said };
}

test('the references pass, and each control fails a check that some control has to fail', (t) => {
  const { root, run } = toy(t);
  assert.equal(run('--reference').status, 0);
  const control = run('--control');
  assert.equal(control.status, 0, control.stdout);
  assert.match(control.stdout, /^3\/3 checks failed under a control$/m);
  assert.deepEqual(control.worktrees, []);

  for (const id of ['one', 'two']) rmSync(join(root, EVAL, `controls/${id}.rude.patch`));
  const without = run('--control');
  assert.equal(without.status, 1);
  assert.match(without.stdout, /^2\/3 checks .+\n {2}never failed: is polite$/m);
});

test('--case takes a ticket, or one of its controls, and then asks no more of them', (t) => {
  const { run } = toy(t);
  const casesOf = ({ stdout }) => [...stdout.matchAll(/^pass +(\S+)/gm)].map(([, id]) => id);
  assert.deepEqual(casesOf(run('--control', '--case', 'one')), [
    'one.more',
    'one.mute',
    'one.rude',
  ]);
  const single = run('--control', '--case', 'one.rude');
  assert.deepEqual(casesOf(single), ['one.rude']);
  assert.equal(single.status, 0);
});

test('an agent gets the ticket and its model in a worktree that nobody wrote in', (t) => {
  const { root, run, said } = toy(t);
  const { status, stdout } = run('--runs', '2', '--model', 'a-model');
  // The third check fails where the file of the ticket before is still there.
  assert.equal(status, 0, stdout);
  const [folder, asked] = readFileSync(said, 'utf8').split('\n');
  assert.notEqual(folder, root);
  assert.match(asked, /^-p Write two\./);
  assert.match(
    readFileSync(said, 'utf8'),
    /Politely\.[\s\S]*--model a-model .*--allowedTools Read,Edit/,
  );
});

test('a saved diff is graded for the ticket that it names', (t) => {
  const { root, run } = toy(t);
  const patch = join(root, EVAL, 'reference/two.patch');
  assert.equal(run('--patch', patch, '--case', 'two').status, 0);
  assert.equal(run('--patch', patch, '--case', 'one').status, 1);
  assert.equal(run('--patch', patch).status, 2);
});

test('a worktree that cannot be installed is tried once, and shows nothing', (t) => {
  const { run, askedOf } = toy(t, { pnpm: 'echo no network; exit 1' });
  const { status, stdout, worktrees } = run('--control');
  assert.equal(status, 2);
  assert.match(stdout, /no network/);
  assert.equal(askedOf().length, 1);
  assert.deepEqual(worktrees, []);
});

test('--ref says where a run starts, and --keep leaves the worktree', (t) => {
  const { root, run } = toy(t);
  assert.match(run('--reference', '--ref', 'nowhere').stdout, /nowhere/);
  const { worktrees } = run('--reference', '--case', 'two', '--keep');
  assert.equal(worktrees.length, 1);
  const [kept] = worktrees[0].split(' ');
  t.after(() => rmSync(join(kept, '..'), { recursive: true, force: true }));
  assert.ok(existsSync(join(kept, 'two')));
  // The evals, with the answers, are not in it.
  assert.ok(!existsSync(join(kept, 'scripts/evals')));
  assert.ok(readdirSync(root).includes('scripts'));
});
