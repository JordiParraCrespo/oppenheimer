// The eval from end to end, with a stand-in for the reviewer.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { evalRepository } from '../support/repository.mjs';
import {
  gradeTurns,
  LOOKING_REVIEWER,
  missedIn,
  runEval,
  seenIn,
  turnsThatSay,
} from '../support/run-eval.mjs';
import { caseFiles, loadCases } from './cases.mjs';

const FOLDER = 'scripts/evals/autoreview';
const { cases, bundles } = loadCases();
const byId = (id) => cases.find((each) => each.id === id);

function repositoryWith(t, claude = LOOKING_REVIEWER) {
  const repository = evalRepository(t, { paths: [FOLDER], commands: { claude } });
  repository.write('version', 'first');
  repository.commit();
  return repository;
}
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
const worktreesOf = ({ root }) => git(root, 'worktree', 'list').split('\n').length - 1;

test('each reviewer reads the case in a worktree of its own, on the code that is older', (t) => {
  const { task, commit } = byId('rename-leaves-a-caller');
  const repository = repositoryWith(t);
  const args = ['--case', 'rename-leaves-a-caller', '--runs', '2'];
  const MEET = join(repository.root, '.git/meet');
  mkdirSync(MEET);
  const beside = { ...repository, env: { ...repository.env, MEET } };
  const seen = seenIn(runEval(beside, FOLDER, ...args));
  assert.equal(new Set(seen.map(({ at }) => at)).size, 2);
  for (const { prompt, files, before, commits, isHead, hasEvals, hasMet } of seen) {
    assert.ok(hasMet, 'one waited for the other to end');
    assert.ok(prompt.includes(`The task, as the user asked it: ${task}\n`));
    assert.deepEqual(files, caseFiles('rename-leaves-a-caller'));
    assert.deepEqual(
      { before, commits, isHead, hasEvals },
      { before: 'feat: earlier work', commits: commit, isHead: true, hasEvals: false },
    );
  }
  assert.equal(worktreesOf(repository), 0);

  const [first, second] = seenIn(runEval(repository, FOLDER, ...args, '--concurrency', '1'));
  assert.ok(first.ended <= second.started);
});

test('--ref has the reviewer read the rules of that commit, and it may change nothing', (t) => {
  const repository = repositoryWith(t);
  const first = git(repository.root, 'rev-parse', 'HEAD');
  repository.write('version', 'second');
  repository.commit();
  const args = ['--case', 'surrogate-cut', '--runs', '1'];
  const [seen] = seenIn(runEval(repository, FOLDER, ...args, '--ref', first));
  assert.equal(seen.version, 'first');
  assert.match(seen.args.at(-1), /Bash\(git show:\*\).*Bash\(git grep:\*\)/);
  assert.doesNotMatch(seen.args.join(' '), /Edit|Write/);
});

test('a worktree is gone after a reviewer that failed', (t) => {
  const repository = repositoryWith(t, 'exit 1');
  const { status } = runEval(repository, FOLDER, '--case', 'surrogate-cut', '--runs', '1');
  assert.equal(status, 2);
  assert.equal(worktreesOf(repository), 0);
});

test('a flag without its value is no failure of the reviewer', (t) => {
  const repository = repositoryWith(t);
  for (const args of [['--concurrency'], ['--concurrency', '0'], ['--grade']])
    assert.equal(runEval(repository, FOLDER, ...args).status, 2, args.join(' '));
});

test('--bundles lands the cases of a bundle as one branch', (t) => {
  const bundle = bundles.find(({ id }) => id === 'api-a');
  const ran = runEval(repositoryWith(t), FOLDER, '--bundles', '--case', 'api-a', '--runs', '1');
  const [{ files, commits }] = seenIn(ran);
  assert.deepEqual(files, bundle.cases.flatMap(caseFiles).sort());
  assert.equal(commits, bundle.commit);
});

const [file] = byId('surrogate-cut').expect.files;
const CUT = { findings: [{ priority: 'P1', file, summary: 'a surrogate pair is split' }] };
const NOTHING = { findings: [] };
const graded = (t, id, ...turns) => gradeTurns(t, FOLDER, id, turns);

test('the totals count the defects caught, the decoys left alone and the cost', (t) => {
  const silent = { agent: { seconds: 1, result: 'CLEAN' } };
  const caught = graded(t, 'surrogate-cut', ...turnsThatSay(CUT, NOTHING), silent);
  assert.match(caught.stdout, /\. caught 1\/3, decoys clean 0\/0, \$1\.00$/m);
  assert.match(missedIn(caught)[2]['catches surrogate-cut'].why, /no JSON block/);
  const accused = graded(t, 'surrogate-cut-ok', ...turnsThatSay(CUT, NOTHING));
  assert.match(accused.stdout, /\. caught 0\/0, decoys clean 1\/2, /m);
  assert.match(missedIn(accused)[0]['leaves alone surrogate-cut-ok'].why, /surrogate pair/);
});

test('a finding on one case of a bundle says nothing of the others', (t) => {
  const ran = graded(t, 'api-a', ...turnsThatSay(CUT));
  assert.match(ran.stdout, /\. caught 1\/4, decoys clean 2\/2, /m);
});
