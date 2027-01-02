// What a changed file outside every package does to a CI run. The regression
// each case guards: a budget bump or a check's own edit forcing a full run
// again, or a CI script edit that stops forcing one. One case reads the packages'
// `turbo.json`, which a branch can change without touching the pipeline, so
// `pnpm check:practices` runs this file on every branch.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { matchesGlob } from 'node:path';
import { test } from 'node:test';
import {
  apiSuitesNeeded,
  auditEvalNeeded,
  classify,
  consoleFilesToFollow,
  goNeeded,
  OWNED_PATHS,
  readsFromDisk,
  rootManifestChange,
  selectedPackages,
  selectionIn,
  toolTestsNeeded,
} from './selection.mjs';

// Regression: some seventy checks and helpers lay loose beside one another, and nobody found the one they needed.
test('every script is in a folder', () => {
  const loose = readdirSync(new URL('..', import.meta.url), { withFileTypes: true })
    .filter((entry) => entry.isFile() && !entry.name.startsWith('.') && entry.name !== 'README.md')
    .map(({ name }) => name);
  assert.deepEqual(loose, [], 'scripts/README.md says which folder is whose');
});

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

test('a repo check the lint job runs, or its test, forces no full run', () => {
  const files = [
    'scripts/checks/repo/feature-flags.mjs',
    'scripts/checks/repo/feature-flags.test.mjs',
    'scripts/checks/api/structure.mjs',
    'scripts/checks/repo/product-sync.mjs',
    'scripts/checks/api/prompt-strings.mjs',
    'scripts/checks/repo/dependency-map.test.mjs',
    'scripts/checks/api/module-graph.mjs',
    'scripts/checks/repo/changesets.mjs',
    'scripts/checks/repo/comments.mjs',
    'scripts/checks/repo/duplication.test.mjs',
    'scripts/checks/repo/dependency-map.json',
    'scripts/checks/repo/duplication-budget.json',
    'scripts/checks/repo/environment-coverage.test.mjs',
  ];
  assert.deepEqual(classify(files), { global: [], lintOnly: files, owners: [] });
});

test("the frontend's checks and their helpers select nothing", () => {
  const files = [
    'scripts/checks/frontend/structure.mjs',
    'scripts/checks/frontend/structure.test.mjs',
    'scripts/checks/frontend/react-compiler.mjs',
    'scripts/checks/frontend/structure/debt.mjs',
    'scripts/checks/frontend/structure/module-boundaries.test.mjs',
    'scripts/checks/frontend/structure/module-layout.mjs',
    'scripts/checks/frontend/structure/react-effects.mjs',
    'scripts/scaffold/feature.mjs',
    'scripts/checks/frontend/structure/skeleton-slab-debt.mjs',
    'scripts/checks/frontend/structure/list-reads.mjs',
    'scripts/checks/frontend/structure/query-state-slots.test.mjs',
    'scripts/checks/frontend/structure/reading-hooks.mjs',
    'scripts/checks/frontend/structure/skeleton-shape.mjs',
    'scripts/checks/frontend/ui-catalog.mjs',
    'scripts/checks/frontend/control-heights.test.mjs',
    'scripts/checks/frontend/control-height-debt.mjs',
  ];
  assert.deepEqual(classify(files), { global: [], lintOnly: files, owners: [] });
});

test('the practices, the review step, the hooks and their tests force no full run', () => {
  const files = [
    '.agents/hooks/verify-guard.mjs',
    '.claude/hooks/oppenheimer-cloud-chat.mjs',
    '.claude/settings.json',
    'packages/tsconfig/depcruise/api-modules.cjs',
    'scripts/checks/repo/practices.test.mjs',
    'scripts/review/practice-review.mjs',
    'scripts/review/practice-review.test.mjs',
    'scripts/review/practice-review.second-look.test.mjs',
    'scripts/review/practice-review/reviews.mjs',
    'scripts/practices/api/raw-time.ledger.json',
    'scripts/checks/repo/rules-held.mjs',
    'scripts/review/stale-sentences.mjs',
    'scripts/review/tests-prove/lane.mjs',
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
      { global: [], lintOnly: [file], owners: ['@oppenheimer/evals'] },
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

test('the checks that run only with the console select it, not everything', () => {
  const owners = ['@oppenheimer/web'];
  for (const file of [
    'scripts/checks/frontend/bundle-size.mjs',
    'scripts/checks/frontend/singletons.mjs',
    'scripts/checks/frontend/singletons.test.mjs',
  ]) {
    assert.deepEqual(classify([file]), { global: [], lintOnly: [], owners }, file);
  }
});

test('the API client check selects the client it reads, not everything', () => {
  // Not the API: with only this file changed its suites have nothing to check,
  // and `plan.mjs` would leave the check itself out with them.
  for (const file of ['scripts/checks/api/client.mjs', 'scripts/checks/api/client.test.mjs']) {
    assert.deepEqual(
      classify([file]),
      { global: [], lintOnly: [], owners: ['@oppenheimer/api-client'] },
      file,
    );
  }
});

const TYPED_PROMPTS =
  'apps/runner/internal/sessions/adapters/agents/claude/testdata/typed-prompts.json';
const IDLE_SCREEN =
  'apps/runner/internal/sessions/adapters/agents/qwen/testdata/screens/idle-full-access.txt';

test('a file that tests outside its package read selects the packages of those tests', () => {
  // Otherwise the branch that breaks such a test is green, and `main` is the first to fail.
  for (const [file, owners] of [
    ['apps/docs/docs/errors.md', ['@oppenheimer/api', '@oppenheimer/runner']],
    ['apps/web/nginx.conf', ['@oppenheimer/api']],
    ['deploy/dev/monitoring/prometheus/api.rules.yaml', ['@oppenheimer/api']],
    [TYPED_PROMPTS, ['@oppenheimer/api']],
    ['apps/mobile/global.css', ['@oppenheimer/frontend-mobile']],
    ['apps/web-showcase/src/lib/toc.ts', ['@oppenheimer/design-system-web']],
    ['packages/frontend/web/package.json', ['@oppenheimer/tsconfig']],
    ['packages/shared/package.json', ['@oppenheimer/tsconfig']],
    ['packages/backend/core/package.json', ['@oppenheimer/tsconfig']],
    ['packages/backend/ddd/package.json', ['@oppenheimer/tsconfig']],
    ['packages/shared/src/sessions/question-keys.ts', ['@oppenheimer/e2e']],
    ['packages/shared/src/sessions/question-picker.ts', ['@oppenheimer/e2e']],
    ['packages/shared/src/sessions/zcode-question.ts', ['@oppenheimer/e2e']],
    ['packages/shared/src/sessions/terminal-cells.ts', ['@oppenheimer/e2e']],
  ]) {
    assert.deepEqual(classify([file]), { global: [], lintOnly: [], owners }, file);
  }
  // The lint job runs this one, and a spec of the API's reads it.
  const both = 'scripts/checks/api/structure.test.mjs';
  assert.deepEqual(classify([both]), {
    global: [],
    lintOnly: [both],
    owners: ['@oppenheimer/api'],
  });
});

/**
 * A file, the folder of a package that reads it from outside, and the task of that package
 * that does: null where the plan starts the step itself, so no result is saved. An owned path
 * with no row here fails the case below. A file from outside that `e2e` starts to import does
 * not: give it a row here and an input there.
 */
const READ_OUTSIDE = [
  ['tsconfig.base.json', 'apps/web', 'typecheck'],
  ['scripts/checks/frontend/bundle-size.mjs', 'apps/web', null],
  ['.env.example', 'apps/api', 'test:integration'],
  ['scripts/checks/api/client.mjs', 'packages/frontend/api-client', null],
  ['apps/docs/docs/errors.md', 'apps/api', 'test'],
  ['apps/docs/docs/errors.md', 'apps/runner', 'test'],
  ['apps/web/nginx.conf', 'apps/api', 'test'],
  ['deploy/dev/monitoring/prometheus/api.rules.yaml', 'apps/api', 'test'],
  [TYPED_PROMPTS, 'apps/api', 'test'],
  [IDLE_SCREEN, 'apps/web', 'test'],
  ['apps/mobile/global.css', 'packages/frontend/mobile', 'test'],
  ['apps/web-showcase/src/lib/toc.ts', 'packages/frontend/design-system/web', 'test'],
  ['packages/shared/package.json', 'packages/tsconfig', 'test'],
  ['scripts/checks/api/structure.test.mjs', 'apps/api', 'test'],
  ['packages/shared/src/sessions/question-keys.ts', 'e2e', 'typecheck'],
  ['apps/web/src/sessions/session-terminal/lib/terminal-runtime.ts', 'e2e', 'typecheck'],
  ['apps/web/src/sessions/lib/session-files.ts', 'e2e', 'typecheck'],
  ['packages/frontend/api-client/src/index.ts', 'e2e', 'typecheck'],
  ['packages/frontend/consumer/src/index.ts', 'e2e', 'typecheck'],
  ['packages/frontend/core/src/kernel.ts', 'e2e', 'typecheck'],
  ['scripts/lib/chromium.d.mts', 'e2e', 'typecheck'],
];
const ROOT = new URL('../../', import.meta.url);
const readJson = (path) => JSON.parse(readFileSync(new URL(path, ROOT), 'utf8'));
/** The settings of a package's task: the root's, and over them the package's own. */
const settingsOf = (folder, task) => {
  const own = `${folder}/turbo.json`;
  const files = ['turbo.json', ...(existsSync(new URL(own, ROOT)) ? [own] : [])];
  return Object.assign({}, ...files.map((file) => readJson(file).tasks[task]));
};
const OWN_FILES = '$TURBO_DEFAULT$';
const FROM_ROOT = '$TURBO_ROOT$/';

// Regression: the type check of `e2e` came back from the cache after an edit of a file that it reads.
test('a task whose result Turborepo saves has in its inputs what it reads outside its package', () => {
  for (const [pattern, ...readers] of OWNED_PATHS) {
    const rows = READ_OUTSIDE.filter(([file]) => pattern.test(file));
    const packages = rows.map(([, folder]) => readJson(`${folder}/package.json`).name);
    const missing = `READ_OUTSIDE needs a row for each reader of ${pattern}`;
    assert.deepEqual(packages.sort(), readers.sort(), missing);
  }
  const { globalDependencies } = readJson('turbo.json');
  for (const [file, folder, task] of READ_OUTSIDE) {
    assert.ok(existsSync(new URL(file, ROOT)), `READ_OUTSIDE names ${file}, which is not there`);
    if (task === null) continue;
    const { cache = true, inputs = [OWN_FILES] } = settingsOf(folder, task);
    if (!cache) continue;
    const outside = inputs.filter((input) => input.startsWith(FROM_ROOT));
    const named = [...globalDependencies, ...outside.map((each) => each.slice(FROM_ROOT.length))];
    const those = `the inputs of ${folder}#${task}`;
    assert.ok(
      named.some((glob) => matchesGlob(file, glob)),
      `${those} do not name ${file}`,
    );
    // The inputs that a task names replace its package's own files.
    assert.ok(inputs.includes(OWN_FILES), `${those} leave out its own files`);
  }
});

test('a check the test job runs is not taken for a lint-only one', () => {
  // `check:public-api` runs in the test job, so its edit must still run it.
  assert.deepEqual(classify(['scripts/checks/api/public-api.mjs']).global, [
    'scripts/checks/api/public-api.mjs',
  ]);
});

test('one global file in a mixed diff is enough for a full run', () => {
  const { global, lintOnly } = classify([
    'apps/api/src/main.ts',
    'scripts/checks/repo/feature-flags.mjs',
    'pnpm-lock.yaml',
  ]);
  assert.deepEqual(global, ['pnpm-lock.yaml']);
  assert.deepEqual(lintOnly, ['scripts/checks/repo/feature-flags.mjs']);
});

test('the tests of the tools are needed for a tool, and for what they may read of the rest', () => {
  const needed = (...changed) => toolTestsNeeded(changed, classify(changed).global);
  assert.equal(needed('.github/workflows/ci.yml', 'docker/Dockerfile.api', '.dockerignore'), false);
  assert.equal(needed('apps/api/src/main.ts', 'scripts/checks/repo/feature-flags.mjs'), false);
  // One that they read is enough, beside however many that they do not.
  assert.equal(needed('scripts/ci/plan.mjs', 'pnpm-lock.yaml'), true);
  assert.equal(needed('scripts/ci/plan.mjs', '.agents/hooks/branch.mjs'), true);
  assert.equal(needed('scripts/ci/run.mjs'), true);
  // Whoever adds a folder to `scripts/` has not said yet that no tool reads it.
  assert.equal(needed('scripts/new/tool.mjs'), true);
});

// A name that one side misspells would read as its default: a step that runs for nothing, or one that never runs.
test('what the selection wrote reaches the plan, and a step that it says nothing of runs', () => {
  const written = 'scope=affected\npackages=["@oppenheimer/web"]\nfilters=\n';
  assert.deepEqual(selectionIn(written), {
    scope: 'affected',
    packages: ['@oppenheimer/web'],
    filters: [],
    lintOnly: [],
    apiSuites: true,
    toolTests: true,
    go: true,
    auditEval: true,
    consoleFiles: null,
  });
  const lines = [
    'scope=affected',
    'packages=["@oppenheimer/docs","@oppenheimer/web"]',
    'filters=--filter=@oppenheimer/docs --filter=@oppenheimer/web',
    'lint_only=["scripts/checks/api/structure.mjs"]',
    'api_suites=false',
    'tool_tests=false',
    'go=false',
    'audit_eval=false',
    'console_files=["apps/web/src/main.tsx"]',
  ];
  assert.deepEqual(selectionIn(lines.join('\n')), {
    scope: 'affected',
    packages: ['@oppenheimer/docs', '@oppenheimer/web'],
    filters: ['--filter=@oppenheimer/docs', '--filter=@oppenheimer/web'],
    lintOnly: ['scripts/checks/api/structure.mjs'],
    apiSuites: false,
    toolTests: false,
    go: false,
    auditEval: false,
    consoleFiles: ['apps/web/src/main.tsx'],
  });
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
  // And these only when one of our tools changed.
  for (const name of ['check:hooks', 'check:tests-prove', 'test:practices']) {
    assert.equal(rootManifestChange(before, with_({ [name]: 'b' })), 'global', name);
  }
  // This one runs whatever changed, as most checks do.
  assert.equal(rootManifestChange(before, with_({ 'lint:design': 'b' })), 'lint-only');
  // A name that only begins like one of these is of another script.
  assert.equal(rootManifestChange(before, with_({ 'check:hooks:new': 'b' })), 'lint-only');
  assert.equal(rootManifestChange(before, with_({ 'lint:design:new': 'b' })), 'global');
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
  assert.equal(auditEvalNeeded(['scripts/checks/frontend/react-compiler.mjs']), true);
  for (const shared of ['check', 'checkout', 'rule-check', 'source-file', 'text'])
    assert.equal(auditEvalNeeded([`scripts/lib/${shared}.mjs`]), true, shared);
  assert.equal(auditEvalNeeded(['scripts/checks/frontend/structure/debt.mjs']), true);
  assert.equal(auditEvalNeeded(['scripts/checks/frontend/structure/list-reads.test.mjs']), false);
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
  assert.equal(follow(['scripts/checks/frontend/bundle-size.mjs']), null);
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
