#!/usr/bin/env node
/**
 * The CI a change passes before it is pushed, run where the change was made.
 *
 * This file is the pipeline's command line; `--help` lists the commands. Pull
 * requests get no GitHub CI: every agent runs this before it pushes, and
 * `.github/workflows/ci.yml` runs `pnpm ci:local --all` on main every four
 * hours, so the report a pull request carries and the scheduled run are the
 * same program. A new CI step goes in `plan.mjs` and nowhere else. The jobs,
 * chosen by `affected.mjs`:
 *
 *   push-ready   what a push waits for: the review, the stack, the evals and the screenshots
 *                (`.agents/hooks/push-ready.mjs`). Not with `--dirty`, and not on GitHub
 *   lint         the checks that read the checkout: linters, types, structure, the written
 *                rules. The plan lists them, and says which run only for a change of what they
 *                read, as the tests of our own tools do. A full run has them all
 *   evals        the frontend audit eval's fixtures (`--all`, or the eval or a check it runs changed)
 *   go           vet, golangci-lint, tests, the runner for every target; on a full run, the
 *                known vulnerabilities
 *   test         build, backend public API, generated files committed, the API document and
 *                its client current, unit tests, the extension and the agents SDK in Chromium,
 *                bundle budget
 *   services     the stack's Postgres, Redis and stubs, then the API built here
 *   integration  the API's suite (Testcontainers, so Docker)
 *   e2e          the API suite against the stack
 *
 * A change to the console's own sources alone runs the console's tests whose
 * imports reach it. Turborepo reuses a result whose inputs did not change, of a
 * build, a type check, the import rules or a test. `--all` always selects
 * everything, and reuses no result of a test.
 *
 * Every job waits for `push-ready`, and then they run side by side (`run.mjs`):
 * the services start while the build runs, `go` once it is done, the suites once
 * the API is up, and `evals` after the unit tests.
 * `--max-parallel <n>` caps how many steps run at once (default: no cap); the
 * scheduled run takes 1 (#595). A stack that serves a console (`stack.mjs up
 * --web`, for the screenshots) stays up with this commit's API in it. One that
 * does not comes down at the end, unless the run ended before `services` began.
 *
 * It runs on the commit checked out, so commit first; it refuses a tree with
 * any uncommitted change, untracked files included. The first failed step stops
 * the run (fail-fast). With `--all` or `--no-fail-fast` it stops the rest of its
 * job, or of its lane where the job has some, and what waits for it; all else runs
 * to its end. The report (HEAD, base, one row per step) is printed and written to
 * `.ci-local/report.md`. Paste it into the pull request, but not one made with
 * `--skip push-ready`. Each step's output is in `.ci-local/logs/`, and the exit
 * code is non-zero when any step failed.
 *
 * `--dirty` is the quick check while working: the lint job only, on the tree
 * as it is, uncommitted files included. Its report goes to
 * `.ci-local/dirty-report.md`, says it is not for a pull request, and leaves
 * `report.md` alone.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readCommandLine } from '../../.agents/hooks/command-line.mjs';
import { plan, SKIPPABLE, teardown } from './plan.mjs';
import { rowOf, runSteps } from './run.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = join(ROOT, '.ci-local');

const USAGE = `
pnpm ci:local                         what the branch touches, against origin/main
pnpm ci:local --all                   everything, as the scheduled run on main does
pnpm ci:local --base origin/feat      against another base
pnpm ci:local --skip e2e,integration  without these jobs
pnpm ci:local --skip push-ready       the other jobs, while a review is still owed
pnpm ci:local --dirty                 the lint job on uncommitted work, before a commit
pnpm ci:local --no-fail-fast          finish every job even after a failure
pnpm ci:local --all --max-parallel 1  one step at a time, as the scheduled run does
`;

const { values } = readCommandLine(USAGE, {
  options: {
    all: { type: 'boolean' },
    base: { type: 'string', default: 'origin/main' },
    skip: { type: 'string', default: '' },
    dirty: { type: 'boolean' },
    'no-fail-fast': { type: 'boolean' },
    'max-parallel': { type: 'string' },
  },
});
const { all, dirty } = values;
const failFast = !all && !values['no-fail-fast'];
const base = all ? null : values.base;
const skip = new Set(values.skip.split(',').filter(Boolean));
const parallel = values['max-parallel'];
const maxParallel = parallel === undefined ? Number.POSITIVE_INFINITY : Number(parallel);
if (parallel !== undefined && !(Number.isInteger(maxParallel) && maxParallel >= 1)) {
  console.error('ci:local: --max-parallel takes a whole number of steps, 1 or more');
  process.exit(2);
}
for (const job of skip) {
  if (!SKIPPABLE.includes(job)) {
    console.error(`ci:local: unknown job "${job}" in --skip; jobs are ${SKIPPABLE.join(', ')}`);
    process.exit(2);
  }
}
if (all && dirty) {
  console.error('ci:local: --dirty checks the work in hand against a base; it does not take --all');
  process.exit(2);
}

function git(...gitArgs) {
  return execFileSync('git', gitArgs, { cwd: ROOT, encoding: 'utf8' }).trim();
}

// selection

/**
 * Brings a branch of `origin` up to date, or ends the run: the report names its
 * base, and whoever merges believes that it was the current one.
 */
function fetchBase(branch) {
  const copy = `refs/remotes/origin/${branch}`;
  const args = ['fetch', '--no-tags', 'origin', `+refs/heads/${branch}:${copy}`];
  if (spawnSync('git', args, { cwd: ROOT, stdio: 'inherit' }).status === 0) return;
  const hasCopy = git('branch', '--remotes', '--list', `origin/${branch}`) !== '';
  const instead = hasCopy
    ? `the copy that is here, which may be old, with \`--base ${copy}\``
    : 'another base, with `--base <ref>`';
  console.error(
    `ci:local: \`origin/${branch}\` could not be fetched: mend that, or check against ${instead}.`,
  );
  process.exit(2);
}

/** Ends the run where a base that is not one of `origin` names nothing here. */
function requireHere(ref) {
  const args = ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`];
  if (spawnSync('git', args, { cwd: ROOT }).status === 0) return;
  console.error(
    `ci:local: there is no branch or commit \`${ref}\` here. For a branch of \`origin\`: \`--base origin/<branch>\`.`,
  );
  process.exit(2);
}

/** Ends the run where no commit is here that the branch and its base both have, as in a shallow clone. */
function requireShared(ref) {
  if (spawnSync('git', ['merge-base', ref, 'HEAD'], { cwd: ROOT }).status === 0) return;
  console.error(
    `ci:local: no commit is here that \`${ref}\` and this branch both have. In a shallow clone, fetch the rest of it: git fetch --unshallow`,
  );
  process.exit(2);
}

/** `affected.mjs`'s outputs, exactly as the workflow reads them. */
function selection() {
  if (base?.startsWith('origin/')) fetchBase(base.slice('origin/'.length));
  else if (base) requireHere(base);
  if (base) requireShared(base);
  const dir = mkdtempSync(join(tmpdir(), 'ci-local-'));
  const output = join(dir, 'output');
  writeFileSync(output, '');
  const env = { ...process.env, GITHUB_OUTPUT: output };
  delete env.GITHUB_BASE_REF;
  delete env.GITHUB_STEP_SUMMARY;
  const affectedArgs = [...(base ? ['--base', base] : []), ...(dirty ? ['--dirty'] : [])];
  execFileSync('node', ['scripts/ci/affected.mjs', ...affectedArgs], {
    cwd: ROOT,
    env,
    stdio: 'inherit',
  });
  const outputs = Object.fromEntries(
    readFileSync(output, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]),
  );
  rmSync(dir, { recursive: true, force: true });
  return {
    scope: outputs.scope,
    packages: JSON.parse(outputs.packages),
    filters: outputs.filters ? outputs.filters.split(' ') : [],
    lintOnly: JSON.parse(outputs.lint_only ?? '[]'),
    apiSuites: outputs.api_suites !== 'false',
    toolTests: outputs.tool_tests !== 'false',
    go: outputs.go !== 'false',
    auditEval: outputs.audit_eval !== 'false',
    consoleFiles: JSON.parse(outputs.console_files ?? 'null'),
  };
}

// run

// The report names a commit, and the selection diffs commits: uncommitted
// changes would be run but not selected for, or selected for but not in the
// commit the report names. An untracked file counts: a build or a test can
// read it, and it will not be pushed. Commit first, or ignore it.
if (!dirty && git('status', '--porcelain') !== '') {
  console.error(
    'ci:local: commit your changes first (or ignore the file); the report is for a commit, and the selection reads commits. `--dirty` checks uncommitted work, lint only.',
  );
  console.error(git('status', '--short'));
  process.exit(2);
}
const head = git('rev-parse', 'HEAD');
const chosen = selection();
const steps = plan(chosen, { dirty, skip, fresh: all });

const logDir = join(OUT, dirty ? 'dirty-logs' : 'logs');
rmSync(logDir, { recursive: true, force: true });
const aborted = new AbortController();
process.once('SIGINT', () => aborted.abort());
process.once('SIGTERM', () => aborted.abort());
const started = Date.now();
let rows;
try {
  rows = await runSteps(steps, {
    cwd: ROOT,
    logDir,
    failFast,
    maxParallel,
    // In GitHub Actions the run's page is the only place to read a log.
    echo: Boolean(process.env.GITHUB_ACTIONS),
    signal: aborted.signal,
  });
} finally {
  // Where the run itself broke there are no rows, and it may have started the stack.
  const down = teardown(rows ?? steps);
  if (down) spawnSync(down[0], down[1], { cwd: ROOT, stdio: 'inherit' });
}
const wall = Math.round((Date.now() - started) / 1000);

// report

for (const job of skip)
  rows.push({ job, name: 'skipped with --skip', status: 'skipped', seconds: 0 });
const failed = rows.filter((r) => r.status === 'failed');
const passed = failed.length === 0 && !aborted.signal.aborted;
const verdict = aborted.signal.aborted ? '⏹️ interrupted' : passed ? '✅ passed' : '❌ failed';
const report = [
  dirty
    ? `### Quick check ${verdict} — uncommitted work, lint only; not a pull request's report`
    : `### Local CI ${verdict}`,
  '',
  `\`${['pnpm ci:local', ...process.argv.slice(2)].join(' ')}\` on \`${head.slice(0, 12)}\`` +
    `${dirty ? ' plus uncommitted changes' : ''}, ` +
    `${base ? `against \`${base}\`` : 'every package'}; scope **${chosen.scope}**, ` +
    `${chosen.packages.length} package(s); ${wall}s wall clock` +
    `${failFast ? ', fail-fast' : ''}.`,
  '',
  '| Job | Step | Result | Time |',
  '| --- | --- | --- | --- |',
  ...rows.map(rowOf),
  '',
].join('\n');
mkdirSync(OUT, { recursive: true });
const reportFile = dirty ? 'dirty-report.md' : 'report.md';
writeFileSync(join(OUT, reportFile), report);
console.log(`\n${report}`);
console.log(`Report written to ${join('.ci-local', reportFile)}; step logs in ${logDir}.`);
process.exit(passed ? 0 : 1);
