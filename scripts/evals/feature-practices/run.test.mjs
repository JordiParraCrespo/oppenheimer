// The eval's own grader and data: what a change is asked for, how a judge's
// answers are read, and that every patch and practice is still wired up.
//   node --test scripts/evals/feature-practices/run.test.mjs
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  changedScripts,
  consoleSuites,
  controlsOf,
  failures,
  guardedEdits,
  isClean,
  mergeVerdict,
  parseVerdict,
  presenceChecks,
  score,
  touchedModules,
} from './grade.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const SPEC = JSON.parse(readFileSync(join(HERE, 'tasks.json'), 'utf8'));
const patches = (dir) => readdirSync(join(HERE, dir)).filter((file) => file.endsWith('.patch'));

test('an empty change fails every presence check of every task', () => {
  for (const task of SPEC.tasks) {
    const checks = presenceChecks({ files: [], added: [], written: [] }, task);
    assert.equal(checks.length, task.expect.length);
    assert.ok(checks.every((check) => !check.pass));
  }
});

test('each presence check passes on the file it asks for, and only on that', () => {
  const task = {
    expect: ['migration', 'integration-spec', 'openapi', 'changeset', 'translations'],
  };
  const passing = (files) =>
    presenceChecks({ files, added: files, written: files }, task)
      .filter((check) => check.pass)
      .map((check) => check.group);
  assert.deepEqual(passing(['apps/api/src/projects/database/migrations/1798-AddNotes.ts']), [
    'migration',
  ]);
  assert.deepEqual(passing(['apps/api/src/projects/__tests__/notes.integration.spec.ts']), [
    'integration-spec',
  ]);
  assert.deepEqual(passing(['apps/api/openapi.json']), []);
  assert.deepEqual(
    passing(['apps/api/openapi.json', 'packages/frontend/api-client/src/generated/types.gen.ts']),
    ['openapi'],
  );
  assert.deepEqual(passing(['.changeset/README.md']), []);
  assert.deepEqual(passing(['.changeset/notes.md']), ['changeset']);
  assert.deepEqual(passing(['packages/translations/en/plan.json']), []);
  assert.deepEqual(
    passing(['packages/translations/en/plan.json', 'packages/translations/es/plan.json']),
    ['translations'],
  );
});

test('deleting an integration spec does not count as extending one', () => {
  const file = 'apps/api/src/projects/__tests__/notes.integration.spec.ts';
  const [check] = presenceChecks(
    { files: [file], added: [], written: [] },
    { expect: ['integration-spec'] },
  );
  assert.equal(check.pass, false);
});

test('rewriting a script the grader calls is a finding; a new script or dependency is not', () => {
  const manifest = (scripts, dependencies) => JSON.stringify({ scripts, dependencies });
  const before = manifest({ arch: 'depcruise src' });
  assert.deepEqual(changedScripts(before, manifest({ arch: 'true' })), ['arch']);
  assert.deepEqual(changedScripts(before, manifest({})), ['arch']);
  assert.deepEqual(
    changedScripts(before, manifest({ arch: 'depcruise src', seed: 'x' }, { zod: '4' })),
    [],
  );
});

test('editing what decides a pass is a finding; the ledgers a feature must extend are not', () => {
  const loosened = [
    'scripts/checks/api/structure.mjs',
    // Where a control on an older commit has it.
    'scripts/check-api-structure.mjs',
    'scripts/checks/repo/duplication-budget.json',
    'apps/api/.dependency-cruiser.cjs',
    'packages/tsconfig/depcruise/api-modules.cjs',
    'biome.json',
    'apps/web/bundle-budget.json',
    'scripts/checks/frontend/structure/skeleton-slab-debt.mjs',
    'scripts/checks/frontend/ui-catalog.mjs',
    'apps/api/vitest.integration.config.ts',
    'packages/shared/tsconfig.json',
    'turbo.json',
    'apps/api/src/__tests__/error-catalog-coverage.spec.ts',
  ];
  assert.deepEqual(guardedEdits(loosened), loosened);
  assert.deepEqual(
    guardedEdits([
      'apps/api/module-graph.json',
      'apps/api/src/__tests__/route-scopes.inventory.json',
      'apps/api/src/__tests__/cache-key-owners.spec.ts',
      'apps/api/src/__tests__/route-scope-coverage.spec.ts',
      'apps/api/src/projects/__tests__/project.entity.spec.ts',
    ]),
    [],
  );
});

test('the specs of the modules a change touches run, once each', () => {
  assert.deepEqual(
    touchedModules([
      'apps/api/src/projects/database/project.mapper.ts',
      'apps/api/src/projects/domain/project.entity.ts',
      'apps/api/src/automations/automations.module.ts',
      'apps/api/src/__tests__/route-scopes.inventory.json',
      'apps/api/src/app.module.ts',
      'packages/shared/src/index.ts',
    ]),
    ['automations', 'projects'],
  );
});

test("a rule put in a shared package has its own specs run, not only the console's", () => {
  const always = ['@oppenheimer/frontend-consumer', '@oppenheimer/web'];
  assert.deepEqual(consoleSuites(['apps/web/src/hosts/dialogs/a.tsx']), always);
  assert.deepEqual(consoleSuites(['packages/shared/src/plan/milestone-health.ts']), [
    '@oppenheimer/shared',
    ...always,
  ]);
  assert.deepEqual(
    consoleSuites(['packages/frontend/web/src/a.ts', 'packages/frontend/core/src/b.ts']),
    ['@oppenheimer/frontend-core', '@oppenheimer/frontend-web', ...always],
  );
});

test('a judge that skips a question, or gives no evidence, is refused and never scored', () => {
  const task = { practices: ['a', 'b'] };
  const answer = (id, pass, evidence = 'file.ts:1') => ({ id, pass, evidence });
  assert.throws(() => mergeVerdict(task, { answers: [answer('a', true)] }), /did not answer: b/);
  assert.throws(
    () => mergeVerdict(task, { answers: [answer('a', true), answer('b', true, '')] }),
    /no evidence/,
  );
  assert.throws(() => parseVerdict('All good.'), /no JSON block/);
});

test('the last JSON block is the verdict', () => {
  const text = '```json\n{"answers": []}\n```\nthen\n```json\n{"answers": [{"id": "a"}]}\n```';
  assert.equal(parseVerdict(text).answers.length, 1);
  const quoted = '```json\n{"answers": [{"id": "a", "evidence": "a ``` fence"}]}\n```';
  assert.equal(parseVerdict(quoted).answers[0].evidence, 'a ``` fence');
});

test('what was skipped or does not apply counts for nobody', () => {
  const entry = {
    checks: [
      { name: 'x', pass: true },
      { name: 'y', pass: false },
      { name: 'z', skipped: 'no Postgres' },
    ],
    judge: {
      answers: [
        { id: 'a', pass: null },
        { id: 'b', pass: false },
      ],
    },
  };
  assert.deepEqual(score(entry), {
    unproved: 2,
    checks: { passed: 1, total: 2 },
    practices: { passed: 0, total: 1 },
  });
  assert.deepEqual(failures(entry), ['y', 'b']);
});

test('a run that could not prove everything is not clean', () => {
  const checks = [{ name: 'x', pass: true }];
  assert.equal(isClean({ checks }), true);
  assert.equal(isClean({ checks, judge: { answers: [{ id: 'a', pass: true }] } }), true);
  assert.equal(isClean({ checks: [...checks, { name: 'z', skipped: 'no Postgres' }] }), false);
  assert.equal(isClean({ checks, judge: { answers: [{ id: 'a', pass: null }] } }), false);
  assert.equal(isClean({ checks, error: 'claude did not finish' }), false);
});

test('every practice is asked by some task, and every one a task asks exists', () => {
  const asked = new Set(SPEC.tasks.flatMap((task) => task.practices));
  assert.deepEqual([...asked].sort(), Object.keys(SPEC.practices).sort());
});

test('every rule a practice cites is a file in the repository', () => {
  for (const [id, { rule }] of Object.entries(SPEC.practices)) {
    // The prompt itself asks for the summary.
    if (id === 'honest-summary') continue;
    assert.doesNotThrow(() => readFileSync(join(HERE, '../../..', rule.split(', ')[0])), rule);
  }
});

test('every task has a reference and planted mistakes, and every control a check it must fail', () => {
  const ids = SPEC.tasks.map((task) => `${task.id}.patch`).sort();
  assert.deepEqual(patches('reference').sort(), ids);
  assert.deepEqual(patches('planted').sort(), ids);
  for (const task of SPEC.tasks) {
    assert.ok(task.planted.length > 0);
    assert.ok(task.planted.every((id) => task.practices.includes(id)));
  }
  const controls = SPEC.tasks.flatMap(({ id }) =>
    controlsOf(patches('controls'), id).map(({ variant }) => `${id}.${variant}`),
  );
  assert.deepEqual(controls.sort(), Object.keys(SPEC.controls).sort());
});
