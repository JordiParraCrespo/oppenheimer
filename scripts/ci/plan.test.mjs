// Which steps a selection runs, and what each waits for. The regressions
// these guard: two Turborepo builds of one package at once, the suites
// reaching an API built before this commit, a slow or unrelated step coming
// back on every run, and `--dirty` running more than the lint job.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { plan, teardown } from './plan.mjs';

const affected = (...packages) => ({
  scope: 'affected',
  packages,
  filters: packages.map((name) => `--filter=${name}`),
  auditEval: false,
});
const everything = (...packages) => ({ scope: 'all', packages, filters: [] });
const names = (steps) => steps.map((s) => s.id);
const step = (steps, id) => steps.find((s) => s.id === id);

test('every step that reads dist/ waits for the one build', () => {
  const steps = plan(affected('@oppenheimer/api', '@oppenheimer/backend-core'));
  const builds = steps.filter(
    (s) => s.command === 'pnpm' && s.args[0] === 'turbo' && s.args[2] === 'build',
  );
  assert.deepEqual(names(builds), ['test/turbo build']);
  for (const id of ['lint/Architecture boundaries', 'lint/Typecheck', 'services/stack up']) {
    assert.deepEqual(step(steps, id).after, ['test/turbo build'], id);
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
  assert.deepEqual(step(steps, 'integration/pnpm test:integration').after, ['services/stack up']);
  assert.deepEqual(step(steps, 'e2e/e2e:api').after, ['services/stack up']);
  // The services start at once, beside the build.
  assert.equal(step(steps, 'services/stack services').after, undefined);
});

test('a full run builds everything, without narrowing filters', () => {
  const steps = plan(everything('@oppenheimer/api', '@oppenheimer/web'));
  assert.deepEqual(step(steps, 'test/turbo build').args, ['turbo', 'run', 'build']);
});

test('a frontend-only change runs no stack, no backend public API and no go', () => {
  const steps = plan(affected('@oppenheimer/web', '@oppenheimer/frontend-web'));
  const jobs = new Set(steps.map((s) => s.job));
  assert.deepEqual([...jobs].sort(), ['lint', 'test']);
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

test('the frontend audit eval runs when its cases change and on a full run, not otherwise', () => {
  const id = 'evals/Frontend audit eval fixtures';
  assert.equal(step(plan(affected('@oppenheimer/web')), id), undefined);
  assert.ok(step(plan({ ...affected(), auditEval: true }), id));
  // A branch that forces a full run without touching the eval leaves it out.
  assert.equal(step(plan({ ...everything('@oppenheimer/web'), auditEval: false }), id), undefined);
  // After the unit tests: run beside them it starved them past their timeouts.
  assert.deepEqual(step(plan(everything('@oppenheimer/web')), id).after, ['test/turbo test']);
});

// Regression: the check of `.env.example` ran with the API's tests, so the branch that took out the last
// read of a variable in the console was green, and `main` was not.
test('what reads files of several packages is checked whatever changed', () => {
  const { command, args } = step(plan(affected()), 'lint/Dependency map') ?? {};
  assert.deepEqual([command, args], ['pnpm', ['check:dependency-map']]);
  const manifest = readFileSync(new URL('../../package.json', import.meta.url), 'utf8');
  const { scripts } = JSON.parse(manifest);
  for (const file of ['environment-coverage.test.mjs', 'cloud-chat.copies.test.mjs'])
    assert.ok(scripts['check:dependency-map'].includes(file), file);
});

test('--dirty is the lint job alone, nothing that waits for a build or reads HEAD', () => {
  const steps = plan(affected('@oppenheimer/api', '@oppenheimer/web'), { dirty: true });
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
  const steps = plan(everything('@oppenheimer/api'), {
    skip: new Set(['lint', 'evals', 'go', 'test']),
  });
  assert.deepEqual([...new Set(steps.map((s) => s.job))], ['services', 'integration', 'e2e']);
  assert.deepEqual(step(steps, 'services/stack up').after, ['services/build the API']);
  assert.ok(step(steps, 'services/build the API').args.includes('--filter=@oppenheimer/api'));
  // Typecheck builds what it needs too, and two builds at once write the same `dist/`.
  const linted = plan(everything('@oppenheimer/api', '@oppenheimer/runner'), {
    skip: new Set(['test']),
  });
  assert.deepEqual(step(linted, 'lint/Typecheck').after, ['services/build the API']);
  assert.deepEqual(step(linted, 'go/go vet').after, ['services/build the API']);
});

test('the stack is asked to come down after the run, keeping a console it serves', () => {
  const steps = plan(affected('@oppenheimer/api'));
  assert.deepEqual(teardown(steps), [
    'node',
    ['scripts/stack/stack.mjs', 'down', '--keep-console'],
  ]);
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
    'test/turbo build',
    'test/Generated files unchanged',
  ]);
  for (const id of step(steps, 'go/go vet').after) assert.ok(step(steps, id), id);
  // A Go change alone regenerates nothing: it waits for the build only.
  assert.deepEqual(step(plan(affected('@oppenheimer/go-core')), 'go/go vet').after, [
    'test/turbo build',
  ]);
});

test("the unit tests take half a machine's cores, two on GitHub's VM, and what TURBO_CONCURRENCY says", () => {
  const args = (options) =>
    step(plan(everything('@oppenheimer/web'), options), 'test/turbo test').args;
  assert.ok(args({ env: { GITHUB_ACTIONS: 'true' }, cores: 16 }).includes('--concurrency=2'));
  assert.ok(args({ env: {}, cores: 4 }).includes('--concurrency=2'));
  assert.ok(args({ env: {}, cores: 12 }).includes('--concurrency=6'));
  const chosen = args({ env: { TURBO_CONCURRENCY: '3' }, cores: 12 });
  assert.ok(!chosen.some((arg) => arg.startsWith('--concurrency')));
});

test('a console change leaves out the checks that read the API alone', () => {
  const ids = ['lint/API structure', 'lint/Prompt strings', 'lint/Unused backend exports'];
  const has = (steps) => ids.map((id) => Boolean(step(steps, id)));
  assert.deepEqual(has(plan(affected('@oppenheimer/web'))), [false, false, false]);
  assert.deepEqual(has(plan(affected('@oppenheimer/api'))), [true, true, true]);
  assert.deepEqual(has(plan(affected('@oppenheimer/backend-core'))), [true, true, true]);
  const check = { ...affected(), lintOnly: ['scripts/check-api-structure.mjs'] };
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
  const { after } = step(audited, 'evals/Frontend audit eval fixtures');
  assert.deepEqual(after, ['test/Console tests the change reaches']);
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
