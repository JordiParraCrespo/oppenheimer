// Which steps a selection runs, and what each waits for. The regressions
// these guard: two Turborepo builds of one package at once, the suites
// reaching an API built before this commit, a slow or unrelated step coming
// back on every run, a run that starts for a branch which still owes a review,
// and `--dirty` running more than the lint job.
import assert from 'node:assert/strict';
import { existsSync, globSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { plan as planOf, SKIPPABLE, teardown } from './plan.mjs';
import { runSteps } from './run.mjs';
import {
  auditEvalNeeded,
  classify,
  isTool,
  rootManifestChange,
  toolTestsNeeded,
} from './selection.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));

/** As on a contributor's machine, wherever this runs: GitHub's is asked for by name. */
const plan = (selection, options) => planOf(selection, { env: {}, ...options });
const affected = (...packages) => ({
  scope: 'affected',
  packages,
  filters: packages.map((name) => `--filter=${name}`),
  toolTests: false,
  auditEval: false,
});
const everything = (...packages) => ({ scope: 'all', packages, filters: [] });
const WHOLE = everything('@oppenheimer/api', '@oppenheimer/web');
/** The plan of a branch that changes one file outside every package, by its path alone. */
const planFor = (file, { manifest, ...options } = {}) => {
  const { global, lintOnly, owners } = classify([file], { manifest });
  const scope = global.length > 0 ? WHOLE : affected(...owners);
  return plan({ ...scope, lintOnly, toolTests: toolTestsNeeded([file], global) }, options);
};
const names = (steps) => steps.map((s) => s.id);
const step = (steps, id) => steps.find((s) => s.id === id);
const PUSH_READY = 'push-ready/What a push waits for';

test('every step that reads dist/ waits for the one build', () => {
  const steps = plan(affected('@oppenheimer/api', '@oppenheimer/backend-core'));
  const builds = steps.filter(
    (s) => s.command === 'pnpm' && s.args[0] === 'turbo' && s.args[2] === 'build',
  );
  assert.deepEqual(names(builds), ['test/turbo build']);
  for (const id of ['lint/Architecture boundaries', 'lint/Typecheck', 'services/stack up']) {
    assert.ok(step(steps, id).after.includes('test/turbo build'), id);
  }
  // The stack is told not to build; the build includes what it starts.
  assert.ok(step(steps, 'services/stack up').args.includes('--no-build'));
  const build = step(steps, 'test/turbo build').args;
  assert.ok(build.includes('--filter=@oppenheimer/api'));
  assert.ok(build.includes('--filter=./packages/backend/*'));
});

test('the suites wait for the API this run started, and stop only the stale API first', () => {
  const steps = plan(affected('@oppenheimer/api'));
  assert.deepEqual(step(steps, 'services/stack down (a stale API)').args, [
    'scripts/stack/stack.mjs',
    'down',
    '--api',
  ]);
  for (const suite of ['integration/pnpm test:integration', 'e2e/e2e:api']) {
    assert.deepEqual(step(steps, suite).after, [PUSH_READY, 'services/stack up'], suite);
  }
  // The services start beside the build.
  assert.equal(step(steps, 'services/stack services').after, undefined);
});

test('a full run builds everything, without narrowing filters', () => {
  const steps = plan(everything('@oppenheimer/api', '@oppenheimer/web'));
  assert.deepEqual(step(steps, 'test/turbo build').args, ['turbo', 'run', 'build']);
});

test('a frontend-only change runs no stack, no backend public API and no go', () => {
  const steps = plan(affected('@oppenheimer/web', '@oppenheimer/frontend-web'));
  const jobs = new Set(steps.map((s) => s.job));
  assert.deepEqual([...jobs].sort(), ['lint', 'push-ready', 'test']);
  assert.equal(step(steps, 'test/Backend public API'), undefined);
  // The web app is built once, by the build.
  assert.equal(steps.filter((s) => s.name === 'build the web app').length, 0);
  assert.ok(step(steps, 'test/First-load budgets'));
});

test('a backend package runs the backend public API check', () => {
  assert.ok(step(plan(affected('@oppenheimer/backend-ddd')), 'test/Backend public API'));
});

test('Go tests run once, in the go job, not again under Turborepo', () => {
  const steps = plan(affected('@oppenheimer/runner', '@oppenheimer/go-core'));
  assert.ok(step(steps, 'go/go test'));
  const test = step(steps, 'test/turbo test').args;
  assert.ok(test.includes('--filter=!@oppenheimer/go-*'));
  assert.ok(test.includes('--filter=!@oppenheimer/runner'));
});

test('a change that only selects the runner runs no Go, in its own job or under Turborepo', () => {
  const steps = plan({ ...affected('@oppenheimer/shared', '@oppenheimer/runner'), go: false });
  assert.ok(steps.every((s) => s.job !== 'go'));
  assert.ok(step(steps, 'test/turbo test').args.includes('--filter=!@oppenheimer/runner'));
  // What tells it apart: the Go files the schemas generate must be the committed ones.
  assert.ok(step(steps, 'test/Generated files unchanged'));
});

test('Go tests run under the race detector where there is a compiler for it', () => {
  const { args } = step(plan(affected('@oppenheimer/runner')), 'go/go test');
  assert.match(args.at(-1), /go test \$race/);
});

test('the vulnerability scan is for a full run, not for a branch in one package', () => {
  const id = 'go/known vulnerabilities';
  assert.ok(step(plan(everything('@oppenheimer/runner')), id));
  assert.equal(step(plan(affected('@oppenheimer/runner')), id), undefined);
});

test('a translations change checks the assembled catalogs', () => {
  const steps = plan(affected('@oppenheimer/translations'));
  assert.deepEqual(step(steps, 'lint/Translations assembled').args.at(-1), '--check');
});

test('the frontend audit eval runs when the selection asks for it: a full run alone is no reason', () => {
  const id = 'evals/Frontend audit eval fixtures';
  assert.equal(step(plan(affected('@oppenheimer/web')), id), undefined);
  assert.ok(step(plan({ ...affected(), auditEval: true }), id));
  // A branch that forces a full run without touching the eval leaves it out.
  assert.equal(step(plan({ ...everything('@oppenheimer/web'), auditEval: false }), id), undefined);
  // After the unit tests: run beside them it starved them past their timeouts.
  assert.deepEqual(step(plan(everything('@oppenheimer/web')), id).after, [
    PUSH_READY,
    'test/turbo test',
  ]);
});

test('the rules are checked whatever changed: the practices and the dependency map', () => {
  const steps = plan(affected());
  for (const [name, script] of [
    ['Practices', 'check:practices'],
    ['Dependency map', 'check:dependency-map'],
  ]) {
    const { command, args } = step(steps, `lint/${name}`) ?? {};
    assert.deepEqual([command, args], ['pnpm', [script]], name);
  }
});

const withoutPushReady = (steps) => {
  assert.ok(steps.length > 0);
  return steps.every(({ id, after = [] }) => ![id, ...after].includes(PUSH_READY));
};

// Regression: it was a step of the lint job. By the time it failed, the API that its record needs
// was down, and without fail-fast every other job ran to its end.
test('a branch that owes what a push waits for starts nothing else', async () => {
  const steps = plan(everything('@oppenheimer/api', '@oppenheimer/web', '@oppenheimer/runner'));
  const { command, args } = step(steps, PUSH_READY);
  assert.deepEqual([command, ...args], ['node', '.agents/hooks/push-ready.mjs']);
  assert.deepEqual(
    [...new Set(steps.map(({ job }) => job))].sort(),
    [...SKIPPABLE, 'services'].sort(),
  );

  const logDir = mkdtempSync(join(tmpdir(), 'ci-plan-test-'));
  after(() => rmSync(logDir, { recursive: true, force: true }));
  const pretended = steps.map((each) => ({
    ...each,
    command: 'test',
    args: [each.id, '!=', PUSH_READY],
  }));
  const rows = await runSteps(pretended, { cwd: logDir, logDir, print: () => {} });
  const began = rows.filter(({ status }) => status !== 'not run');
  assert.deepEqual(names(began), [PUSH_READY]);
  assert.equal(teardown(rows), null, 'and the stack stays up for the record');
});

test('what a push waits for is not asked of uncommitted work, on GitHub, or when it is skipped', () => {
  const api = affected('@oppenheimer/api');
  assert.ok(withoutPushReady(plan(api, { dirty: true })));
  // The records that answer it are on the machine they were made on.
  assert.ok(withoutPushReady(plan(api, { env: { GITHUB_ACTIONS: 'true' } })));
  assert.ok(withoutPushReady(plan(api, { skip: new Set(['push-ready']) })));
  assert.ok(SKIPPABLE.includes('push-ready'));
});

test('--dirty is the lint job alone, nothing that waits for a build or reads HEAD', () => {
  const selection = { ...affected('@oppenheimer/api', '@oppenheimer/web'), auditEval: true };
  const steps = plan(selection, { dirty: true });
  assert.deepEqual([...new Set(steps.map((s) => s.job))], ['lint']);
  assert.ok(steps.every((s) => s.after === undefined));
  assert.equal(step(steps, 'lint/Audit evals stay plantable'), undefined);
});

test('--skip leaves a job out, and skipping both suites starts no stack', () => {
  const steps = plan(affected('@oppenheimer/api'), { skip: new Set(['integration', 'e2e']) });
  assert.ok(steps.every((s) => !['services', 'integration', 'e2e'].includes(s.job)));
  assert.equal(teardown(steps), null);
});

test('the suites without the test job build the API they run against', () => {
  const env = { GITHUB_ACTIONS: 'true' };
  const steps = plan(everything('@oppenheimer/api'), {
    skip: new Set(['lint', 'evals', 'go', 'test']),
    env,
  });
  assert.deepEqual([...new Set(steps.map((s) => s.job))], ['services', 'integration', 'e2e']);
  assert.deepEqual(step(steps, 'services/stack up').after, ['services/build the API']);
  assert.ok(step(steps, 'services/build the API').args.includes('--filter=@oppenheimer/api'));
  // Typecheck builds what it needs too, and two builds at once write the same `dist/`.
  const linted = plan(everything('@oppenheimer/api', '@oppenheimer/runner'), {
    skip: new Set(['test']),
    env,
  });
  assert.deepEqual(step(linted, 'lint/Typecheck').after, ['services/build the API']);
  assert.deepEqual(step(linted, 'go/go vet').after, ['services/build the API']);
});

test('the stack is asked to come down after a run that touched it, keeping a console it serves', () => {
  const rows = plan(affected('@oppenheimer/api')).map((each) => ({ ...each, status: 'not run' }));
  assert.equal(teardown(rows), null);
  rows.find(({ job }) => job === 'services').status = 'stopped';
  assert.deepEqual(teardown(rows), ['node', ['scripts/stack/stack.mjs', 'down', '--keep-console']]);
});

test('step ids are unique, and every wait names a step of the plan', () => {
  const steps = plan(everything('@oppenheimer/api', '@oppenheimer/web', '@oppenheimer/runner'));
  const ids = names(steps);
  assert.equal(new Set(ids).size, ids.length);
  for (const s of steps) for (const id of s.after ?? []) assert.ok(ids.includes(id), id);
});

test('an API reached only by files that its suites never read runs its unit tests alone', () => {
  const steps = plan({
    ...affected('@oppenheimer/api', '@oppenheimer/translations'),
    apiSuites: false,
  });
  assert.ok(steps.every((s) => !['services', 'integration', 'e2e'].includes(s.job)));
  assert.ok(step(steps, 'test/turbo test').args.includes('--filter=@oppenheimer/api'));
});

test("the extension's suite runs in Playwright's image where CI asks for it", () => {
  const id = 'test/Extension in Chromium';
  assert.equal(step(plan(affected('@oppenheimer/extension'), { env: {} }), id).command, 'pnpm');
  const docker = step(
    plan(affected('@oppenheimer/extension'), { env: { CI_EXTENSION_IN_DOCKER: '1' } }),
    id,
  );
  assert.equal(docker.command, 'docker');
  assert.match(docker.args.join(' '), /mcr\.microsoft\.com\/playwright:v\d+\.\d+\.\d+-noble/);
});

test('a change to the agents SDK is packed, run in Chromium and held to its public API', () => {
  const steps = plan(affected('@oppenheimer/agents-sdk'), { env: {} });
  const ids = names(steps);
  const build = ids.indexOf('test/turbo build');
  for (const id of [
    'test/Backend public API',
    'test/Agents SDK, packed',
    'test/Agents SDK in Chromium',
  ]) {
    assert.ok(ids.indexOf(id) > build, id);
  }
  assert.ok(!names(plan(affected('@oppenheimer/web'))).some((id) => id.includes('Agents SDK')));
});

test('Go waits for every step that rewrites the generated Go files', () => {
  const steps = plan(affected('@oppenheimer/shared', '@oppenheimer/runner'));
  assert.deepEqual(step(steps, 'go/go vet').after, [
    PUSH_READY,
    'test/turbo build',
    'test/Generated files unchanged',
  ]);
  for (const id of step(steps, 'go/go vet').after) assert.ok(step(steps, id), id);
  // A Go change alone regenerates nothing: it waits for the build only.
  assert.deepEqual(step(plan(affected('@oppenheimer/go-core')), 'go/go vet').after, [
    PUSH_READY,
    'test/turbo build',
  ]);
});

test("the unit tests take half a machine's cores, two on GitHub's VM, and what TURBO_CONCURRENCY says", () => {
  const args = (options) =>
    step(plan(everything('@oppenheimer/web'), options), 'test/turbo test').args;
  assert.ok(args({ env: { GITHUB_ACTIONS: 'true' }, cores: 16 }).includes('--concurrency=2'));
  assert.ok(args({ env: {}, cores: 4 }).includes('--concurrency=2'));
  assert.ok(args({ env: {}, cores: 12 }).includes('--concurrency=6'));
  // A half that is no whole number is rounded down, and never to fewer than two.
  assert.ok(args({ env: {}, cores: 11 }).includes('--concurrency=5'));
  assert.ok(args({ env: {}, cores: 1 }).includes('--concurrency=2'));
  const chosen = args({ env: { TURBO_CONCURRENCY: '3' }, cores: 12 });
  assert.ok(!chosen.some((arg) => arg.startsWith('--concurrency')));
});

test('a console change leaves out the checks that read the API alone', () => {
  const ids = ['lint/API structure', 'lint/Prompt strings', 'lint/Unused backend exports'];
  const has = (steps) => ids.map((id) => Boolean(step(steps, id)));
  assert.deepEqual(has(plan(affected('@oppenheimer/web'))), [false, false, false]);
  assert.deepEqual(has(plan(affected('@oppenheimer/api'))), [true, true, true]);
  assert.deepEqual(has(plan(affected('@oppenheimer/backend-core'))), [true, true, true]);
  const check = { ...affected(), lintOnly: ['scripts/checks/api/structure.mjs'] };
  assert.deepEqual(has(plan(check)), [true, true, true]);
  assert.deepEqual(has(plan(everything('@oppenheimer/web'))), [true, true, true]);
});

const API_CLIENT = 'test/API document and client are current';

test('the API document and its client are checked when either side changes, and on a full run', () => {
  assert.ok(step(plan(affected('@oppenheimer/api')), API_CLIENT));
  assert.ok(step(plan(affected('@oppenheimer/api-client')), API_CLIENT));
  assert.ok(step(plan(everything('@oppenheimer/api', '@oppenheimer/api-client')), API_CLIENT));
  assert.equal(step(plan(affected('@oppenheimer/web')), API_CLIENT), undefined);
  // Copy the API never reads is in no route and no DTO.
  const copy = { ...affected('@oppenheimer/api', '@oppenheimer/translations'), apiSuites: false };
  assert.equal(step(plan(copy), API_CLIENT), undefined);
});

test('the API client check runs after the one build, which includes the API it reads', () => {
  for (const name of ['@oppenheimer/api', '@oppenheimer/api-client']) {
    // Without the suites too: they are what else asks for the API's build.
    const steps = plan(affected(name), { skip: new Set(['integration', 'e2e']) });
    const inJob = names(steps.filter((s) => s.job === 'test'));
    assert.ok(inJob.indexOf(API_CLIENT) > inJob.indexOf('test/turbo build'), name);
    assert.ok(step(steps, 'test/turbo build').args.includes('--filter=@oppenheimer/api'), name);
  }
  // A client change starts no stack: its check needs the API built, not running.
  assert.equal(teardown(plan(affected('@oppenheimer/api-client'))), null);
});

const { scripts } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
/** What a step runs: where it starts a script of the root package.json, what that one says. */
const commandOf = ({ command, args }) =>
  (command === 'pnpm' ? scripts[args[0]] : args.join(' ')) ?? '';
/** The test files that these steps run, as their commands name them. */
function testsIn(steps) {
  const globs = steps
    .map(commandOf)
    .join(' ')
    .split(' ')
    .filter((word) => word.endsWith('.test.mjs'));
  return new Set(globs.flatMap((glob) => globSync(glob, { cwd: ROOT })));
}

// Regression: the plan named each eval's tests one by one, and those of one eval never ran.
test('every test of a script, an eval or a hook runs on a full run', () => {
  const run = testsIn(plan(everything('@oppenheimer/api', '@oppenheimer/web')));
  const tests = globSync('{scripts,.agents/hooks}/**/*.test.mjs', { cwd: ROOT });
  assert.deepEqual(
    tests.filter((file) => !run.has(file)),
    [],
  );
});

const COMPONENT = 'apps/web/src/hosts/screens/hosts-settings/host-row.tsx';
/** Of what we work with and not of the product: a tool, an eval, this pipeline. */
const isOurs = (file) => isTool(file) || /^scripts\/(ci|evals)\//.test(file);

// Regression: every branch waited minutes for the tests of tools that it had not touched.
test('a change of the console runs those tests of our tools that read the repository, and no other', () => {
  const quick = new Set([
    '.agents/hooks/arch-check.packages.test.mjs',
    '.agents/hooks/cloud-chat.copies.test.mjs',
    '.agents/hooks/rules-first.tables.test.mjs',
    'scripts/ci/selection.test.mjs',
    'scripts/practices/ledgers.test.mjs',
    'scripts/practices/questions.test.mjs',
    'scripts/practices/samples.test.mjs',
    'scripts/practices/database/unscoped-read.test.mjs',
    'scripts/checks/repo/rules-held.test.mjs',
    ...globSync('scripts/evals/*/run.test.mjs', { cwd: ROOT }),
  ]);
  for (const file of [
    COMPONENT,
    // Ordinary work changes these two, and the checks that run every time read them.
    'scripts/practices/api/raw-time.ledger.json',
    'scripts/practices/held.json',
  ])
    for (const options of [{}, { dirty: true }]) {
      const run = [...testsIn(planFor(file, options))];
      assert.deepEqual(new Set(run.filter(isOurs)), quick, file);
    }
});

// Regression: the check of `.env.example` ran with the API's tests, so the branch that took out the last
// read of a variable in the console was green, and `main` was not.
test('a change of the console runs the check of `.env.example`', () => {
  assert.ok(testsIn(planFor(COMPONENT)).has('scripts/checks/repo/environment-coverage.test.mjs'));
});

/** The tests that a branch of the console leaves out: they wait for a change of what they test. */
function waitingTests() {
  const run = testsIn(planFor(COMPONENT));
  return [...testsIn(plan(everything()))].filter((file) => !run.has(file));
}

/** These files, what they import, and what that imports. */
function withImports(files) {
  const loaded = new Set(files);
  // The set grows while it is read.
  for (const file of loaded) {
    const text = readFileSync(join(ROOT, file), 'utf8');
    for (const [, path] of text.matchAll(/(?:from |import\()'(\.[^']+)'/g)) {
      const imported = join(dirname(file), path);
      // An import in the text of a fixture leads nowhere.
      if (existsSync(join(ROOT, imported))) loaded.add(imported);
    }
  }
  return loaded;
}

// Regression: an edit of `check:hooks` counted for the lint job alone, which runs it only when a tool changed.
test('an edit of a script in the root package.json runs the step that starts it', () => {
  const ofAScript = plan(WHOLE).filter(
    ({ command, args }) => command === 'pnpm' && scripts[args[0]],
  );
  assert.ok(step(ofAScript, 'lint/Agent hooks'));
  for (const { id, args } of ofAScript) {
    const edited = JSON.stringify({ scripts: { ...scripts, [args[0]]: 'edited' } });
    const manifest = rootManifestChange(JSON.stringify({ scripts }), edited);
    const branch = planFor('package.json', { manifest });
    assert.ok(step(branch, id), `an edit of ${args[0]} does not run ${id}`);
  }
});

// Regression: an edit of `frontend/singletons.mjs`, which runs only with the console, did not run it.
test('an edit of a check, or of a script that it imports, runs that check', () => {
  for (const ofAFullRun of plan(WHOLE)) {
    const { id } = ofAFullRun;
    const words = commandOf(ofAFullRun).split(' ');
    const checks = words.filter((word) => word.startsWith('scripts/checks/'));
    // What a package's file selects is Turborepo's to say, and `planFor` does not ask it.
    const read = [...withImports(checks)].filter((file) => file.startsWith('scripts/'));
    for (const file of read)
      assert.ok(step(planFor(file), id), `an edit of ${file} does not run ${id}`);
  }
});

test('every test that waits runs when a tool changes, or what a test of a tool imports', () => {
  const waiting = waitingTests();
  for (const file of [
    '.agents/hooks/session-start.sh',
    '.claude/settings.json',
    '.claude/hooks/oppenheimer-cloud-chat.mjs',
    'scripts/practices/questions/api.json',
    'scripts/practices/jobs/old-text.md',
    // A test of the hooks starts these two.
    'scripts/checks/repo/dependency-map.mjs',
    'scripts/evals/record.mjs',
    ...withImports(waiting.filter(isTool)),
  ])
    for (const options of [{}, { dirty: true }]) {
      const run = testsIn(planFor(file, options));
      assert.deepEqual(
        waiting.filter((each) => !run.has(each)),
        [],
        file,
      );
    }
});

// Regression: a branch that changed a workflow waited up to 17 minutes for the tests of tools, which read none.
test('a full run leaves out the tests of the tools where nothing they read changed, and runs every other', () => {
  for (const file of ['.github/workflows/deploy-dev.yml', 'scripts/ci/plan.mjs']) {
    const run = new Set(names(planFor(file)));
    assert.deepEqual(
      names(plan(WHOLE)).filter((id) => !run.has(id)),
      ['lint/Tests of the practices', 'lint/Tests prove', 'lint/Agent hooks'],
      file,
    );
  }
  for (const file of ['pnpm-lock.yaml', 'scripts/lib/check.mjs', 'biome.json', 'package.json']) {
    assert.deepEqual(names(planFor(file)), names(plan(WHOLE)), file);
  }
});

test("a change of an eval, or of a script that starts one, runs the tests of every eval and of this pipeline, while a tool's wait", () => {
  const waiting = waitingTests();
  const ofNoTool = waiting.filter((file) => !isTool(file));
  for (const lintOnly of [['scripts/evals/bot-skills/cases.json'], ['package.json']]) {
    const run = testsIn(plan({ ...affected(), lintOnly }));
    assert.deepEqual(
      waiting.filter((file) => run.has(file)),
      ofNoTool,
      lintOnly[0],
    );
  }
});

test('the tests of the evals run when something that one of them imports changes', () => {
  const ofEvals = waitingTests().filter((file) => file.startsWith('scripts/evals/'));
  for (const file of withImports(ofEvals)) {
    const run = testsIn(planFor(file));
    assert.deepEqual(
      ofEvals.filter((each) => !run.has(each)),
      [],
      file,
    );
  }
});

test("the frontend audit's fixtures run when a check that reads them changes, or a script that one imports", () => {
  const checks = [
    'scripts/evals/frontend-audit/validate.mjs',
    'scripts/checks/frontend/structure.mjs',
    'scripts/checks/frontend/react-compiler.mjs',
  ];
  const scripts = [...withImports(checks)].filter((file) => /^(scripts|\.agents)\//.test(file));
  assert.ok(scripts.length > checks.length);
  assert.deepEqual(
    scripts.filter((file) => !auditEvalNeeded([file])),
    [],
  );
});

test('a change to the console alone runs the tests it reaches, not the whole suite', () => {
  const file = 'apps/web/src/routes/_authenticated/plan/$id.tsx';
  const steps = plan({ ...affected('@oppenheimer/web'), consoleFiles: [file] });
  assert.equal(step(steps, 'test/turbo test'), undefined);
  const { args } = step(steps, 'test/Console tests the change reaches');
  assert.ok(args.includes('related'));
  assert.ok(args.at(-1).endsWith(`/${file}`));
  assert.ok(step(plan(affected('@oppenheimer/web')), 'test/turbo test'));
  // The audit eval still waits for whichever unit tests there are.
  const audited = plan({ ...affected('@oppenheimer/web'), consoleFiles: [file], auditEval: true });
  const { after, args: fixtures } = step(audited, 'evals/Frontend audit eval fixtures');
  assert.deepEqual(fixtures, ['scripts/evals/frontend-audit/validate.mjs']);
  assert.deepEqual(after, [PUSH_READY, 'test/Console tests the change reaches']);
});

test('--all reuses no saved test result; a branch does', () => {
  const all = everything('@oppenheimer/api', '@oppenheimer/runner');
  const has = (options, id, flag) => step(plan(all, options), id).args.join(' ').includes(flag);
  for (const fresh of [true, false]) {
    assert.equal(has({ fresh }, 'test/turbo test', '--force'), fresh);
    assert.equal(has({ fresh }, 'integration/pnpm test:integration', '--force'), fresh);
    // Forcing alone would start a second build of what the tests depend on.
    assert.equal(has({ fresh }, 'test/turbo test', '--only'), fresh);
    // Go would reuse a pass after a file outside its module changed.
    assert.ok(has({ fresh }, 'go/go test', '-count=1'));
  }
});
