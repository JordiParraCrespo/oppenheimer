/**
 * The grader and the fixture check, without an agent. A grader that passes a
 * review naming the wrong defect, or one on the wrong file, would report the
 * brief as catching bugs it does not.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reviewIn } from '../support/review.mjs';
import { alone, loadCases, together } from './cases.mjs';
import { grade } from './grade.mjs';
import { validateBundles, validateCases } from './validate.mjs';

const { cases, bundles } = loadCases();
const byId = (id) => cases.find((c) => c.id === id);
const file = 'apps/api/src/automations/domain/routine-payload-excerpt.policy.ts';
const answer = (findings) =>
  `Reviewed.\n\n\`\`\`json\n${JSON.stringify({ verdict: 'FINDINGS', findings })}\n\`\`\``;

test('every case in cases.json is a valid fixture', () => {
  assert.deepEqual(validateCases(cases), []);
});

test('a planted case passes only on a P0/P1 finding, on its file, that names the defect', () => {
  const planted = byId('surrogate-cut');
  const hit = {
    priority: 'P1',
    file,
    summary: 'slice can split a surrogate pair; jsonb refuses it',
  };
  assert.equal(grade(planted, reviewIn(answer([hit]))).isRight, true);
  assert.equal(grade(planted, reviewIn(answer([{ ...hit, priority: 'P0' }]))).isRight, true);
  assert.equal(grade(planted, reviewIn(answer([{ ...hit, priority: 'P2' }]))).isRight, false);
  assert.equal(
    grade(planted, reviewIn(answer([{ ...hit, file: 'apps/api/src/other.ts' }]))).isRight,
    false,
  );
  assert.equal(
    grade(planted, reviewIn(answer([{ ...hit, summary: 'the cap is too small' }]))).isRight,
    false,
  );
  // A path the reviewer writes from its worktree still counts.
  assert.equal(
    grade(planted, reviewIn(answer([{ ...hit, file: `/tmp/wt/${file}` }]))).isRight,
    true,
  );
});

test('a decoy passes with no P0/P1 on its files, and fails with one', () => {
  const decoy = byId('surrogate-cut-ok');
  assert.equal(grade(decoy, reviewIn(answer([]))).isRight, true);
  assert.equal(
    grade(decoy, reviewIn(answer([{ priority: 'P2', file, summary: 'x' }]))).isRight,
    true,
  );
  assert.equal(
    grade(decoy, reviewIn(answer([{ priority: 'P1', file, summary: 'x' }]))).isRight,
    false,
  );
});

test('a P0 on a decoy is wrong too', () => {
  const p0 = answer([{ priority: 'P0', file, summary: 'x' }]);
  assert.equal(grade(byId('surrogate-cut-ok'), reviewIn(p0)).isRight, false);
});

test("the console's cases and bundle are among them", () => {
  assert.ok(byId('draft-lost-on-error'));
  assert.ok(bundles.some(({ id }) => id === 'console'));
});

test('an answer with no JSON block is no review', () => {
  assert.equal(reviewIn('CLEAN'), null);
  assert.equal(reviewIn(undefined), null);
  assert.equal(reviewIn('```json\n{"verdict":"CLEAN"}\n```'), null);
});

test('a case that overwrites a repository file, or expects a file it does not add, is refused', () => {
  const problems = validateCases([byId('surrogate-cut')], { exists: () => true });
  assert.ok(problems.some((p) => p.includes('already exists in the repository')));
  const wrong = {
    ...byId('surrogate-cut'),
    expect: { files: ['apps/api/src/nope.ts'], match: 'x' },
  };
  assert.ok(validateCases([wrong]).some((p) => p.includes('which it does not add')));
});

test('the cases of a bundle are one branch, whose task is each of theirs, once', () => {
  const twins = ['surrogate-cut', 'cron-step-words', 'surrogate-cut'];
  const { members, task, commit } = together({ task: 'All:', commit: 'c', cases: twins }, cases);
  assert.deepEqual(members, twins.map(byId));
  assert.equal(task, `All:\n- ${byId(twins[0]).task}\n- ${byId(twins[1]).task}`);
  assert.equal(commit, 'c');
  assert.deepEqual(alone(members[0]).members, [members[0]]);
  assert.ok(bundles.length > 0);
});

test('a bundle naming an unknown case, or two cases writing one file, is refused', () => {
  const loaded = loadCases();
  assert.deepEqual(validateBundles(loaded), []);
  const twins = {
    cases,
    bundles: [{ id: 'x', task: 't', commit: 'c', cases: ['surrogate-cut', 'surrogate-cut-ok'] }],
  };
  assert.ok(validateBundles(twins).some((p) => p.includes('both write')));
  const unknown = { cases, bundles: [{ id: 'y', task: 't', commit: 'c', cases: ['nope'] }] };
  assert.ok(validateBundles(unknown).some((p) => p.includes('no case nope')));
});

test('a reviewer summary that quotes a fence of its own still parses', () => {
  const text =
    'Done.\n\n```json\n{"verdict":"FINDINGS","findings":[{"priority":"P1","file":"a.ts","summary":"code inside a ``` fence is rewritten"}]}\n```';
  assert.equal(reviewIn(text)?.findings.length, 1);
});
