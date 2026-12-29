// What a changed file outside every package does to a CI run. The regression
// each case guards: a budget bump or a check's own edit forcing a full run
// again, or a CI script edit that stops forcing one.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  apiSuitesNeeded,
  auditEvalNeeded,
  classify,
  consoleFilesToFollow,
  goNeeded,
  readsFromDisk,
  rootManifestChange,
  selectedPackages,
} from './selection.mjs';

test('the pipeline, the lockfile and the workflow still force a full run', () => {
  for (const file of [
    'scripts/ci/local.mjs',
    'scripts/ci/plan.mjs',
    'scripts/stack/stack.mjs',
    'pnpm-lock.yaml',
    'turbo.json',
    '.github/workflows/ci.yml',
  ]) {
    assert.deepEqual(classify([file]).global, [file], file);
  }
});

test('a repo check the lint job runs, or its test, selects nothing', () => {
  const files = [
    'scripts/check-feature-flags.mjs',
    'scripts/check-feature-flags.test.mjs',
    'scripts/check-api-structure.mjs',
  ];
  assert.deepEqual(classify(files), { global: [], lintOnly: files, owners: [] });
});

test("the frontend's checks and their helpers select nothing", () => {
  const files = [
    'scripts/check-frontend-structure.mjs',
    'scripts/check-frontend-structure.test.mjs',
    'scripts/check-react-compiler.mjs',
    'scripts/nested-ternaries.mjs',
    'scripts/react-effects.mjs',
    'scripts/skeleton-slab-debt.mjs',
    'scripts/query-state-slots.test.mjs',
    'scripts/ui-catalog.mjs',
  ];
  assert.deepEqual(classify(files), { global: [], lintOnly: files, owners: [] });
});

test("an eval's cases select nothing", () => {
  const file = 'scripts/evals/frontend-audit/cases/u7-slab/case.json';
  assert.deepEqual(classify([file]), { global: [], lintOnly: [file], owners: [] });
});

test("an eval's own code selects the evals, whose typecheck reads it", () => {
  for (const file of ['scripts/evals/bot-react/run.ts', 'scripts/evals/package.json']) {
    assert.deepEqual(
      classify([file]),
      { global: [], lintOnly: [], owners: ['@oppenheimer/evals'] },
      file,
    );
  }
  // TypeScript a graded agent is given is a case, not the eval's code.
  const given = 'scripts/evals/frontend-audit/cases/u7-slab/src/panel.ts';
  assert.deepEqual(classify([given]), { global: [], lintOnly: [given], owners: [] });
});

test("Turborepo counting an eval's case as the evals package's selects nothing", () => {
  const evals = '@oppenheimer/evals';
  assert.deepEqual(selectedPackages([evals], []), []);
  assert.deepEqual(selectedPackages([evals, '@oppenheimer/web'], []), ['@oppenheimer/web']);
  // Their own code, the API's and the SDK's are what they compile.
  assert.deepEqual(selectedPackages([evals], [evals]), [evals]);
  for (const name of ['@oppenheimer/api', '@oppenheimer/evals-sdk']) {
    assert.deepEqual(selectedPackages([name, evals], []), [name, evals]);
  }
});

test('the bundle check selects the app it weighs, not everything', () => {
  assert.deepEqual(classify(['scripts/check-bundle-size.mjs']), {
    global: [],
    lintOnly: [],
    owners: ['@oppenheimer/web'],
  });
});

test('the API client check selects the client it reads, not everything', () => {
  // Not the API: with only this file changed its suites have nothing to check,
  // and `plan.mjs` would leave the check itself out with them.
  for (const file of ['scripts/check-api-client.mjs', 'scripts/check-api-client.test.mjs']) {
    assert.deepEqual(
      classify([file]),
      { global: [], lintOnly: [], owners: ['@oppenheimer/api-client'] },
      file,
    );
  }
});

test('a check the test job runs is not taken for a lint-only one', () => {
  // `check:public-api` runs in the test job, so its edit must still run it.
  assert.deepEqual(classify(['scripts/check-backend-public-api.mjs']).global, [
    'scripts/check-backend-public-api.mjs',
  ]);
});

test('one global file in a mixed diff is enough for a full run', () => {
  const { global, lintOnly } = classify([
    'apps/api/src/main.ts',
    'scripts/check-feature-flags.mjs',
    'pnpm-lock.yaml',
  ]);
  assert.deepEqual(global, ['pnpm-lock.yaml']);
  assert.deepEqual(lintOnly, ['scripts/check-feature-flags.mjs']);
});

test("a package's own file is left to Turborepo", () => {
  assert.deepEqual(classify(['apps/api/src/main.ts', 'packages/shared/src/index.ts']), {
    global: [],
    lintOnly: [],
    owners: [],
  });
});

const API_DIRS = ['apps/api', 'packages/translations', 'packages/backend/i18n'];

test("the console's copy alone gives the API's suites nothing to check", () => {
  assert.equal(
    apiSuitesNeeded(
      [
        'packages/translations/en/sessions.json',
        'packages/translations/es/sessions.json',
        'packages/translations/en/index.json',
        'packages/translations/en/browser.json',
        'packages/translations/es/index.json',
      ],
      API_DIRS,
    ),
    false,
  );
});

test('the copy the API renders, or anything else of its, runs them', () => {
  for (const file of [
    'packages/translations/en/emails.json',
    'packages/translations/es/errors.json',
    'packages/translations/namespaces.json',
    'packages/translations/locales.ts',
    'packages/backend/i18n/src/translator.ts',
    'apps/api/src/main.ts',
  ]) {
    assert.equal(
      apiSuitesNeeded([file, 'packages/translations/en/sessions.json'], API_DIRS),
      true,
      file,
    );
  }
});

test('a new eval or repo check in the root package.json runs lint, and any other edit everything', () => {
  const manifest = (scripts, rest = {}) => JSON.stringify({ scripts, ...rest });
  const before = manifest({ test: 'turbo run test', 'check:bundle': 'a' });
  const with_ = (more) => manifest({ test: 'turbo run test', 'check:bundle': 'a', ...more });
  assert.equal(rootManifestChange(before, with_({ 'eval:new': 'tsx x' })), 'lint-only');
  assert.equal(rootManifestChange(before, with_({ 'check:new': 'node x' })), 'lint-only');
  // The test job runs these.
  assert.equal(rootManifestChange(before, with_({ 'check:bundle': 'b' })), 'global');
  assert.equal(rootManifestChange(before, with_({ 'check:public-api': 'b' })), 'global');
  assert.equal(rootManifestChange(before, with_({ test: 'b' })), 'global');
  // Lint runs this one only with the web app, so lint alone could skip it.
  assert.equal(rootManifestChange(before, with_({ 'check:singletons': 'b' })), 'global');
  const dependency = manifest(JSON.parse(before).scripts, { devDependencies: { turbo: '3' } });
  assert.equal(rootManifestChange(before, dependency), 'global');

  assert.deepEqual(classify(['package.json']).global, ['package.json']);
  assert.deepEqual(classify(['package.json'], { manifest: 'lint-only' }), {
    global: [],
    lintOnly: ['package.json'],
    owners: [],
  });
});

test('the example environment selects the API and its suites, not everything', () => {
  assert.deepEqual(classify(['.env.example']).owners, ['@oppenheimer/api']);
  assert.equal(apiSuitesNeeded(['.env.example'], ['apps/api']), true);
});

test('the frontend audit eval is needed when its cases or the checks it runs change', () => {
  assert.equal(auditEvalNeeded(['scripts/evals/frontend-audit/cases.json']), true);
  assert.equal(auditEvalNeeded(['scripts/check-react-compiler.mjs']), true);
  assert.equal(auditEvalNeeded(['apps/web/src/main.tsx', 'pnpm-lock.yaml']), false);
});

test("only a change inside the console's own sources is followed to the tests it reaches", () => {
  const reader = 'apps/web/src/sessions/__tests__/reads-css.spec.ts';
  const follow = (changed, packages = ['@oppenheimer/web'], exists = () => true) =>
    consoleFilesToFollow({ changed, packages, readers: [reader], exists });
  const file = 'apps/web/src/hosts/screens/hosts-settings/host-row.tsx';

  // The spec that reads from disk comes along: no import says what it needs.
  assert.deepEqual(follow([file, 'README.md']), [file, reader]);
  // A shared package reaches the console through its build, which hides it.
  assert.equal(follow([file], ['@oppenheimer/frontend-web', '@oppenheimer/web']), null);
  assert.equal(follow([file, 'apps/web/vitest.config.ts']), null);
  assert.equal(follow([file, 'apps/web/package.json']), null);
  // Nothing leads to a deleted file.
  assert.equal(
    follow([file], undefined, () => false),
    null,
  );
  // The console selected by a script it owns, with no source of its own changed.
  assert.equal(follow(['scripts/check-bundle-size.mjs']), null);
});

test('a source that reads others from disk is told apart from one that imports them', () => {
  assert.equal(readsFromDisk("import { readFileSync } from 'node:fs';"), true);
  assert.equal(readsFromDisk("import css from '../styles.css?raw';"), true);
  assert.equal(readsFromDisk("const all = import.meta.glob('./*.ts');"), true);
  assert.equal(readsFromDisk("import { useHosts } from './hooks';"), false);
});

test("the backend's unused-code config runs the check it configures", () => {
  assert.deepEqual(classify(['knip.backend.json']).lintOnly, ['knip.backend.json']);
});

// Every change to the shared schemas selects the runner, and ran Go's lint,
// tests and four builds on Go code that was the same as on main.
test('the Go job is needed for a change to what it reads, and not for one that only selects the runner', () => {
  for (const file of [
    'apps/runner/internal/link/link.go',
    // What a change to the link protocol writes, and commits.
    'apps/runner/internal/link/protocol.gen.go',
    'packages/go/core/crash/crash.go',
    'e2e/netsim/main.go',
    'go.work',
    '.golangci.yml',
    'apps/docs/docs/errors.md',
    // The host's facts are written by hand in Go: only a runner test, reading
    // this, tells that the two drifted apart.
    'packages/shared/protocol-schema/protocol.schema.json',
  ]) {
    assert.equal(goNeeded(['README.md', file]), true, file);
  }
  assert.equal(
    goNeeded(['packages/shared/src/agents/catalog.ts', 'e2e/tests/api/bots.spec.ts']),
    false,
  );
});

test('the page a runner test reads selects the runner, which the docs package alone would not', () => {
  assert.deepEqual(classify(['apps/docs/docs/errors.md']).owners, ['@oppenheimer/runner']);
});
