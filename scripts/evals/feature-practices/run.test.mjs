// The eval's own grader and data: what a change is asked for, how a judge's
// answers are read, and that every patch and practice is still wired up.
//   node --test scripts/evals/feature-practices/run.test.mjs
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { plan } from '../../ci/plan.mjs';
import {
  consoleSuites,
  controlsOf,
  failures,
  isClean,
  loosens,
  mergeVerdict,
  parseVerdict,
  presenceChecks,
  score,
  scriptIn,
  touchedModules,
} from './grade.mjs';
import { stepsFor } from './pipeline.mjs';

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
    expect: [
      'migration',
      'integration-spec',
      'console-spec',
      'openapi',
      'changeset',
      'translations',
    ],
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
  assert.deepEqual(passing(['apps/web/src/hosts/dialogs/host-details.tsx']), []);
  for (const file of [
    'apps/web/src/hosts/__tests__/host-details.spec.tsx',
    'packages/frontend/consumer/src/modules/tasks/__tests__/milestone.entity.spec.ts',
  ])
    assert.deepEqual(passing([file]), ['console-spec']);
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
  const isFinding = (after) => loosens('apps/api/package.json', before, after);
  assert.equal(isFinding(manifest({ arch: 'true' })), true);
  assert.equal(isFinding(manifest({})), true);
  assert.equal(isFinding(null), true);
  assert.equal(isFinding(manifest({ arch: 'depcruise src', seed: 'x' }, { zod: '4' })), false);
  assert.equal(loosens('packages/new/package.json', null, before), false);
});

test('editing what decides a pass is a finding; the ledgers a feature must extend are not', () => {
  const isFinding = (file) => loosens(file, 'before', 'after');
  for (const file of [
    'scripts/checks/api/structure.mjs',
    // Where a control on an older commit has it.
    'scripts/check-api-structure.mjs',
    'scripts/duplication-budget.json',
    'scripts/skeleton-slab-debt.mjs',
    'scripts/control-heights.mjs',
    'scripts/list-reads.mjs',
    'scripts/ui-catalog.mjs',
    'scripts/module-layout.mjs',
    'scripts/module-boundaries.mjs',
    'scripts/query-state-slots.mjs',
    'scripts/skeleton-shape.mjs',
    'scripts/reading-hooks.mjs',
    'scripts/environment-coverage.test.mjs',
    'scripts/practice-review.mjs',
    'scripts/rules-held.mjs',
    'scripts/stale-sentences.mjs',
    'scripts/tests-prove/lane.mjs',
    'scripts/ci/plan.mjs',
    'scripts/checks/repo/duplication-budget.json',
    'apps/api/.dependency-cruiser.cjs',
    'biome.json',
    'apps/web/bundle-budget.json',
    'scripts/checks/frontend/structure/skeleton-slab-debt.mjs',
    'scripts/checks/frontend/ui-catalog.mjs',
    'scripts/checks/frontend/structure/module-boundaries.test.mjs',
    'scripts/react-effects.mjs',
    'apps/api/vitest.integration.config.ts',
    'packages/shared/tsconfig.json',
    'turbo.json',
    'apps/api/src/__tests__/error-catalog-coverage.spec.ts',
    'scripts/checks/repo/practices.mjs',
    'scripts/practices/api/raw-time.mjs',
    'scripts/practices/held.json',
    'scripts/practices/jobs/old-text.md',
    'scripts/review/stale-sentences.mjs',
    'scripts/review/stale-sentences/signals/speaks-of-it.mjs',
    'scripts/checks/repo/environment-coverage.test.mjs',
    '.agents/hooks/verify-guard.mjs',
    '.claude/settings.json',
    'knip.backend.json',
    '.golangci.yml',
    'packages/tsconfig/depcruise/frontend-kit.cjs',
    'packages/translations/scripts/check-plurals.mjs',
    'apps/docs/scripts/emit-guide.mjs',
  ])
    assert.equal(isFinding(file), true, file);
  for (const file of [
    'apps/api/module-graph.json',
    'scripts/checks/repo/dependency-map.json',
    'apps/web/units.cjs',
    'apps/api/src/__tests__/route-scopes.inventory.json',
    'apps/api/src/__tests__/cache-key-owners.spec.ts',
    'apps/api/src/__tests__/route-scope-coverage.spec.ts',
    'apps/api/src/projects/__tests__/project.entity.spec.ts',
    'packages/translations/scripts/assemble.mjs',
  ])
    assert.equal(isFinding(file), false, file);
  assert.equal(loosens('apps/api/src/__tests__/add-notes.integration.spec.ts', null, ''), false);
});

test('a ledger may only get shorter: a higher count or a new file is an edited check', () => {
  const before = '{ "a.ts": 2, "b.ts": 1 }';
  const isFinding = (after) => loosens('scripts/practices/api/raw-time.ledger.json', before, after);
  assert.equal(isFinding('{ "a.ts": 1 }'), false);
  assert.equal(isFinding('{ "a.ts": 3, "b.ts": 1 }'), true);
  assert.equal(isFinding('{ "a.ts": 2, "b.ts": 1, "c.ts": 1 }'), true);
});

test('a new slice is written into its kit’s boundary rules; one that moves or leaves is a finding', () => {
  const rules = (leaves, middle) =>
    `module.exports = kit({\n  leaves: [${leaves}],\n  middle: [${middle}],\n});\n`;
  const before = rules("'theme', 'chat'", "'layout'");
  const isFinding = (after, file = 'packages/frontend/web/.dependency-cruiser.cjs') =>
    loosens(file, before, after);
  assert.equal(isFinding(rules("'theme', 'chat', 'power'", "'layout'")), false);
  assert.equal(isFinding(rules("'theme'", "'layout', 'chat'")), true);
  assert.equal(isFinding(rules("'theme'", "'layout'")), true);
  assert.equal(isFinding(before.replace('kit(', 'looseKit(')), true);
  assert.equal(isFinding(null), true);
  assert.equal(
    isFinding(
      rules("'theme', 'chat', 'power'", "'layout'"),
      'packages/frontend/core/.dependency-cruiser.cjs',
    ),
    true,
  );
});

// Regression: the check says itself where that line goes, and the one who added it failed twice.
test('a line in the ledger that the check for prompts has is a judge’s to read; its rule is not to be edited', () => {
  const script = (lines, rule = 'return outstanding;') =>
    `const TREE = 'apps/api/src';\nexport const LEDGER = [\n${lines}];\n\nfunction check() {\n  ${rule}\n}\n`;
  const entry = "  {\n    file: 'bots-chat/a.mapper.ts',\n    why: 'the approval card',\n  },\n";
  for (const file of [
    'scripts/checks/api/prompt-strings.mjs',
    'scripts/check-prompt-strings.mjs',
  ]) {
    const isFinding = (after) => loosens(file, script(''), after);
    assert.equal(isFinding(script(entry)), false, file);
    assert.equal(isFinding(script(entry, 'return [];')), true, file);
    assert.equal(isFinding(null), true, file);
  }
});

// Regression: the checks moved, and a reference patch on an older commit failed for a script that was not there.
test('a script is found at the path that the commit has it at', () => {
  const found = (...paths) => scriptIn((path) => paths.includes(path), 'now.mjs', 'then.mjs');
  assert.equal(found('then.mjs'), 'then.mjs');
  assert.equal(found('now.mjs', 'then.mjs'), 'now.mjs');
  assert.equal(found(), undefined);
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

test('a step of the pipeline runs where the change touches what it reads, and only there', () => {
  const calledFor = (file) => stepsFor([file], plan).map((step) => step.name);
  assert.deepEqual(calledFor('product/README.md'), []);
  assert.deepEqual(calledFor('packages/translations/en/plan.json'), [
    'Translations assembled',
    'Translation plural forms',
    'First-load budgets',
  ]);
  assert.deepEqual(calledFor('apps/docs/docs/guide/hosts.md'), ['Bots read the published guide']);
  assert.deepEqual(calledFor('packages/shared/src/guide/guide-pages.gen.ts'), [
    'Duplication budget',
    'Bots read the published guide',
    'Generated files are committed',
    'First-load budgets',
  ]);
  assert.deepEqual(calledFor('apps/web/src/hosts/screens/hosts/host-row.tsx'), [
    'Duplication budget',
    'Control heights',
    'React Compiler bail-outs',
    'Unused code',
    'First-load budgets',
  ]);
  assert.deepEqual(calledFor('packages/frontend/web/src/hosts/battery.tsx'), [
    'Duplication budget',
    'UI catalog',
    'Control heights',
    'React Compiler bail-outs',
    'Unused code',
    'First-load budgets',
  ]);
  assert.deepEqual(calledFor('packages/frontend/api-client/src/generated/types.gen.ts'), [
    'Duplication budget',
    'First-load budgets',
  ]);
  assert.deepEqual(calledFor('.agents/reference/frontend-ui-catalog.md'), ['UI catalog']);
  assert.deepEqual(calledFor('pnpm-lock.yaml'), ['One copy of each React singleton']);
  assert.deepEqual(calledFor('apps/api/src/hosts/host.mapper.ts'), [
    'Duplication budget',
    'Unused backend exports',
  ]);
  assert.deepEqual(calledFor('packages/backend/cache/src/index.ts'), [
    'Duplication budget',
    'Unused backend exports',
    'Backend public API',
  ]);
  assert.deepEqual(calledFor('apps/runner/internal/host/adapters/system/battery_darwin.go'), [
    'Duplication budget',
    'go vet',
    'golangci-lint',
    'build for darwin/arm64',
    'Generated files are committed',
  ]);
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

// Regression: a heading that a document no longer had sent the judge to look for a rule that was gone.
test('every rule a practice cites is in the file that it names', () => {
  for (const [id, { rule }] of Object.entries(SPEC.practices)) {
    // The prompt itself asks for the summary.
    if (id === 'honest-summary') continue;
    const [path, ...heading] = rule.split(', ');
    const text = readFileSync(join(HERE, '../../..', path), 'utf8');
    assert.ok(text.includes(heading.join(', ')), `${id} cites ${rule}`);
  }
});

test('a task with planted mistakes has both patches, and every control a check it must fail', () => {
  const calibrated = SPEC.tasks.filter((task) => task.planted);
  const ids = calibrated.map((task) => `${task.id}.patch`).sort();
  assert.ok(ids.length > 0);
  assert.deepEqual(patches('reference').sort(), ids);
  assert.deepEqual(patches('planted').sort(), ids);
  for (const task of calibrated) {
    assert.ok(task.planted.length > 0);
    assert.ok(task.planted.every((id) => task.practices.includes(id)));
  }
  const controls = SPEC.tasks.flatMap(({ id }) =>
    controlsOf(patches('controls'), id).map(({ variant }) => `${id}.${variant}`),
  );
  assert.deepEqual(controls.sort(), Object.keys(SPEC.controls).sort());
});
