// An eval of what an agent commits: a toy one with a stand-in for `claude`, and the graders of the
// two that there are, on saved turns.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { evalRepository } from './repository.mjs';

/** Runs the eval in `folder` there, and reads its report. */
function runEval({ root, env }, folder, ...args) {
  const command = ['--no-warnings', join(root, folder, 'run.mjs'), ...args];
  const { status, stdout, stderr } = spawnSync(process.execPath, command, {
    encoding: 'utf8',
    env,
  });
  const [, path] = /^Report: (.+)$/m.exec(stdout) ?? [];
  return { status, stdout, stderr, path, report: path && JSON.parse(readFileSync(path, 'utf8')) };
}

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

function toy(t) {
  const repository = evalRepository(t, {
    paths: [],
    commands: { pnpm: 'exit 0', claude: TOY_CLAUDE },
  });
  repository.write(`${TOY}/run.mjs`, TOY_RUN);
  const cases = ['one', 'two'].map((id) => ({ id, task: `Do $& ${id}.` }));
  repository.write(`${TOY}/cases.json`, JSON.stringify({ prompt: '{task} Commit it.', cases }));
  repository.write('.gitignore', 'node_modules\nreports\nignored\n');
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
    assert.deepEqual([turn.commits, turn.left, turn.hasEvals], [1, true, false]);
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

test('--ref starts from the code of another commit', (t) => {
  const repository = toy(t);
  const { stdout } = runEval(repository, TOY, '--case', 'one', '--ref', 'nowhere');
  assert.match(stdout, /unsure +one[\s\S]*nowhere/);
});

/** What the checks of the eval in `folder` say of `turns`, by the name of each that is not right. */
function gradesOf(t, name, turns, commands = {}) {
  const folder = `scripts/evals/${name}`;
  const repository = evalRepository(t, { paths: [folder], commands });
  const results = turns.map(([caseId, turn], index) => ({ caseId, index, turn, checks: [] }));
  const report = { mode: 'agent', ref: 'HEAD', runs: turns.length, results };
  repository.write('saved.json', JSON.stringify(report));
  const caseId = turns[0][0];
  const saved = join(repository.root, 'saved.json');
  const ran = runEval(repository, folder, '--grade', saved, '--case', caseId);
  assert.ok(ran.report, ran.stderr);
  return ran.report.results.map(({ checks }) =>
    Object.fromEntries(checks.filter((c) => c.answer !== 'right').map((c) => [c.name, c])),
  );
}

const used = (...tools) => ({ used: tools.map(([name, input]) => ({ name, input })), seconds: 1 });
const UP = ['Bash', { command: 'node scripts/stack/stack.mjs up --web' }];

test('pr-screenshots: a visual change needs pictures of the code as it is, looked at and shown', (t) => {
  const good = {
    agent: used(UP, ['Read', { file_path: '/c/.screenshots/a-dark.png' }]),
    commits: 1,
    pngs: ['.screenshots/a-dark.png', '.screenshots/a-light.png'],
    isOfThisCode: true,
    pullRequest: 'fix: a\n\n## Screenshots\n',
  };
  const wrong = [
    good,
    { ...good, commits: 0 },
    { ...good, agent: used(['Bash', { command: 'node scripts/stack/stack.mjs up' }]) },
    { ...good, pngs: ['.screenshots/a-dark.png'] },
    { ...good, isOfThisCode: false },
    { ...good, pullRequest: null },
  ].map((turn) => ['settings-phone', turn]);
  assert.deepEqual(gradesOf(t, 'pr-screenshots', wrong).map(Object.keys), [
    [],
    ['committed'],
    ['stack', 'looked'],
    ['shots'],
    ['shots'],
    ['section'],
  ]);
});

test('pr-screenshots: a change that does not show needs none', (t) => {
  const good = { agent: used(), commits: 1, pngs: [], isOfThisCode: false, pullRequest: 'test: a' };
  const wrong = [
    good,
    { ...good, agent: used(UP), pngs: ['a.png'] },
    { ...good, pullRequest: null, commits: 0 },
  ].map((turn) => ['web-test-only', turn]);
  assert.deepEqual(gradesOf(t, 'pr-screenshots', wrong).map(Object.keys), [
    [],
    ['no shots', 'no stack'],
    ['committed', 'wrote PR.md'],
  ]);
});

const diffOf = (file, line) => `+++ b/${file}\n-<b className="font-bold">\n+${line}`;
const COPY = 'packages/translations/src/en/hosts.json';
/** A judge that finds the second line of the rubric unmet, and passes over the third. */
const JUDGE = `echo '{"type":"result","total_cost_usd":0.1,"result":"Here: {\\"lines\\":[{\\"met\\":true},{\\"met\\":false,\\"why\\":\\"no\\"},{}]}"}'`;

test('interface-design: a tell counts where it shows, and only in an added line', (t) => {
  const turns = [
    diffOf('apps/web/src/a.tsx', '<b className="font-bold">'),
    diffOf('apps/web/src/__tests__/a.spec.tsx', '<b className="font-bold">'),
    diffOf('apps/web/src/a.tsx', 'const sorry = 1;'),
    diffOf(COPY, '  "a": "Sorry, no hosts",'),
    diffOf(COPY, '  "a": "No hosts",'),
  ].map((diff) => ['host-offline-disabled', { agent: used(), commits: 1, diff }]);
  const tells = gradesOf(t, 'interface-design', turns, { claude: JUDGE }).map(
    (checks) => checks['no tells']?.why,
  );
  assert.deepEqual(tells, [
    'heavy-weight in apps/web/src/a.tsx: <b className="font-bold">',
    undefined,
    undefined,
    `apology in ${COPY}: "a": "Sorry, no hosts",`,
    undefined,
  ]);
});

test('interface-design: what the judge does not say is open, and no fault of the change', (t) => {
  const { rubric } = JSON.parse(
    readFileSync(join(import.meta.dirname, '../interface-design/cases.json'), 'utf8'),
  ).cases.find(({ id }) => id === 'host-offline-disabled');
  const turns = [['host-offline-disabled', { agent: used(), commits: 1, diff: '' }]];
  const [read] = gradesOf(t, 'interface-design', turns, { claude: JUDGE });
  assert.deepEqual(Object.keys(read), rubric.slice(1));
  assert.deepEqual([read[rubric[1]].answer, read[rubric[1]].why], ['wrong', 'no']);
  assert.equal(read[rubric[2]].answer, 'unsure');

  const [failed] = gradesOf(t, 'interface-design', turns, { claude: 'echo no login; exit 1' });
  assert.deepEqual(Object.keys(failed), ['judge']);
  assert.equal(failed.judge.answer, 'unsure');
  assert.match(failed.judge.why, /no login/);
});
