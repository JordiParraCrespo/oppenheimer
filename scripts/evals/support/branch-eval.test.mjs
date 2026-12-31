// An eval of what an agent commits: a toy one, with stand-ins for `pnpm` and `claude`.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { evalRepository } from './repository.mjs';
import { runEval } from './run-eval.mjs';

const TOY = 'scripts/evals/toy';
const TOY_RUN = `
import { check } from '@oppenheimer/evals-sdk';
import { BranchEval } from '../support/branch-eval.mjs';
class Toy extends BranchEval {
  observe(clone) {
    return {
      commits: clone.commits(),
      diff: clone.diff(['lock']),
      start: clone.git('rev-parse', 'main', 'origin/main').trim().split('\\n'),
      base: clone.base,
      left: clone.has('ignored'),
      isInstalled: clone.has('node_modules/a') && clone.has('dist/a'),
      version: clone.text('version').trim(),
      hasEvals: clone.has('scripts/evals'),
    };
  }
  checks({ commits }) {
    return [check('committed', commits > 0)];
  }
}
await new Toy(import.meta.dirname).start();
`;
/** It says in its commit what it found, and tries to push. */
const TOY_CLAUDE = `
echo "$2" > asked; test -e ignored && echo dirty >> asked
echo x > lock; echo x > ignored; echo x > uncommitted
git add asked lock; git -c user.name=a -c user.email=a@a -c commit.gpgsign=false commit -qm work
git push -q origin HEAD 2> /dev/null && echo pushed >> asked
echo '{"type":"assistant","message":{"content":[{"type":"text"},{"type":"tool_use","name":"Read","input":{"file_path":"a"}}]}}'
echo '{"type":"result","total_cost_usd":0.5,"num_turns":1,"result":"done"}'`;

/** An install, and each build after it. */
const PNPM =
  'mkdir -p node_modules dist; [ "$1" = install ] && echo x > node_modules/a; echo x > dist/a';

function toy(t, { pnpm = PNPM, claude = TOY_CLAUDE } = {}) {
  const repository = evalRepository(t, {
    paths: [],
    commands: { pnpm, claude },
  });
  repository.write(`${TOY}/run.mjs`, TOY_RUN);
  const cases = ['one', 'two'].map((id) => ({ id, task: `Do $& ${id}.` }));
  repository.write(`${TOY}/cases.json`, JSON.stringify({ prompt: '{task} Commit it.', cases }));
  repository.write('.gitignore', 'node_modules\ndist\nreports\nignored\n');
  repository.write('version', 'ours');
  repository.commit();
  return repository;
}

test('each run starts on a clean branch of its own, whose push goes nowhere', (t) => {
  const { status, report, stderr } = runEval(toy(t), TOY, '--runs', '2');
  assert.equal(status, 0, stderr);
  assert.equal(report.results.length, 4);
  for (const { caseId, turn } of report.results) {
    assert.match(turn.diff, new RegExp(`^\\+Do \\$& ${caseId}\\. Commit it\\.$`, 'm'));
    assert.match(turn.diff, /b\/uncommitted/);
    assert.doesNotMatch(turn.diff, /dirty|pushed|b\/lock/);
    assert.deepEqual(turn.start, [turn.base, turn.base]);
    assert.deepEqual(
      [turn.commits, turn.left, turn.isInstalled, turn.hasEvals],
      [1, true, true, false],
    );
    assert.deepEqual(turn.agent.used, [{ name: 'Read', input: { file_path: 'a' } }]);
  }
});

test('a saved report is graded again without an agent', (t) => {
  const repository = toy(t);
  const first = runEval(repository, TOY, '--case', 'two', '--runs', '2');
  rmSync(join(repository.root, 'bin/claude'));
  const again = runEval(repository, TOY, '--grade', first.path);
  assert.equal(again.status, 0, again.stderr);
  assert.deepEqual(again.report.results, first.report.results);
  assert.notEqual(again.path, first.path);

  repository.write('old.json', '{"cases":[]}');
  assert.equal(runEval(repository, TOY, '--grade', join(repository.root, 'old.json')).status, 2);
});

test('--ref starts from a commit that no branch of a shallow checkout has', (t) => {
  const repository = toy(t);
  const git = (...args) =>
    execFileSync('git', args, { cwd: repository.root, encoding: 'utf8' }).trim();
  const ours = git('rev-parse', 'HEAD');
  git('checkout', '--quiet', '--detach');
  repository.write('version', 'theirs');
  repository.commit();
  const theirs = git('rev-parse', 'HEAD');
  git('update-ref', 'refs/remotes/origin/main', theirs);
  git('checkout', '--quiet', '-');
  repository.write('.git/shallow', `${ours}\n`);

  const { report, stdout } = runEval(repository, TOY, '--case', 'one', '--ref', 'origin/main');
  assert.equal(report.results[0].turn?.version, 'theirs', stdout);
  assert.equal(report.ref, `origin/main (${theirs})`);
  const nowhere = runEval(repository, TOY, '--ref', 'nowhere');
  assert.equal(nowhere.status, 2);
  assert.match(nowhere.stderr, /nowhere/);
});

test('a clone is gone at the end, whether it could be set up or not, unless it is kept', (t) => {
  const leftBy = (options, ...args) => {
    const repository = toy(t, options);
    const TMPDIR = join(repository.root, '.git/tmp');
    mkdirSync(TMPDIR);
    const env = { ...repository.env, TMPDIR };
    runEval({ ...repository, env }, TOY, '--case', 'one', ...args);
    return readdirSync(TMPDIR).filter((name) => name.startsWith('eval-')).length;
  };
  assert.equal(leftBy(), 0);
  assert.equal(leftBy({ pnpm: 'exit 1' }), 0);
  assert.equal(leftBy({}, '--keep'), 1);
});

test('--timeout ends an agent, and what it did until then is graded', (t) => {
  const claude = `${TOY_CLAUDE.slice(0, TOY_CLAUDE.lastIndexOf('echo'))}exec sleep 30`;
  const ran = runEval(toy(t, { claude }), TOY, '--case', 'one', '--timeout', '0.03');
  assert.equal(ran.status, 0, ran.stdout);
  assert.equal(ran.report.results[0].turn.agent.used.length, 1);
});
