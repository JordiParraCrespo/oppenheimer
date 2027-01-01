#!/usr/bin/env node
/**
 * Decides what a CI run has to do from what the branch changed.
 *
 * Given a base (`--base`, as `local.mjs` passes it, or `GITHUB_BASE_REF`),
 * Turborepo's change detection (`turbo ls --affected`) names the workspace
 * packages the diff touches plus everything that depends on them; the jobs
 * then build, test and package only those. No base (the scheduled run on
 * main), or a change to something no package owns but every job relies on
 * (the workflow itself, the lockfile, the Docker context), runs everything —
 * the safety net that keeps a selection mistake on a branch from reaching
 * main. Such a change still leaves out what reads none of the files: the tests
 * of our own tools (`tool_tests`) and the frontend audit eval (`audit_eval`).
 *
 * Outputs, written to $GITHUB_OUTPUT (and printed when run by hand):
 *
 *   scope     "all" or "affected"
 *   packages  JSON array of package names to run tasks for
 *   filters   `--filter=<name>` per package, empty when scope is "all"
 *   images    JSON array of apps whose Docker image to build
 *
 *   lint_only JSON array of the changed files that the lint job reads and that
 *             force no full run
 *   api_suites "false" when the API is affected only by files that neither suite
 *             reads, so its integration and e2e suites have nothing to check
 *   tool_tests "false" when nothing that the tests of our own tools read changed;
 *             always "true" without a base
 *   go        "false" when nothing the Go job reads changed; always "true"
 *             without a base
 *   audit_eval "false" when neither the frontend audit eval nor a script it
 *             uses changed; always "true" without a base
 *   console_files JSON array of the files whose reach decides which of the
 *             console's tests run, or null for its whole suite
 *
 *   node scripts/ci/affected.mjs                 # in CI: reads GITHUB_* env
 *   node scripts/ci/affected.mjs --base origin/main   # locally
 *   node scripts/ci/affected.mjs --base origin/main --dirty   # with uncommitted work
 *
 * Which paths have no package, or count for more than theirs, is `selection.mjs`.
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import {
  apiSuitesNeeded,
  auditEvalNeeded,
  classify,
  consoleFilesToFollow,
  goNeeded,
  readsFromDisk,
  rootManifestChange,
  selectedPackages,
  toolTestsNeeded,
} from './selection.mjs';

/** App directory under apps/ → the workspace package the image is built from. */
const IMAGES = {
  api: '@oppenheimer/api',
  web: '@oppenheimer/web',
  docs: '@oppenheimer/docs',
};

function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8' }).trim();
}

function turboPackages(args, env = {}) {
  const out = execFileSync('pnpm', ['exec', 'turbo', 'ls', '--output=json', ...args], {
    encoding: 'utf8',
    env: { ...process.env, TURBO_TELEMETRY_DISABLED: '1', ...env },
  });
  return JSON.parse(out).packages.items.map((p) => p.name);
}

/** The directories of the packages a filter selects. */
function turboPaths(args) {
  const out = execFileSync('pnpm', ['exec', 'turbo', 'ls', '--output=json', ...args], {
    encoding: 'utf8',
    env: { ...process.env, TURBO_TELEMETRY_DISABLED: '1' },
  });
  return JSON.parse(out).packages.items.map((p) => p.path);
}

function baseRef() {
  const flag = process.argv.indexOf('--base');
  if (flag !== -1) return process.argv[flag + 1];
  // Set by GitHub on pull_request events only; the scheduled run has no base.
  const branch = process.env.GITHUB_BASE_REF;
  if (!branch) return null;
  // Make the remote-tracking ref exist and be current, whatever the checkout
  // fetched: both the diff and Turbo's SCM base read it, and a missing ref
  // would fail the job rather than fall back to a full run.
  execFileSync(
    'git',
    ['fetch', '--no-tags', 'origin', `+refs/heads/${branch}:refs/remotes/origin/${branch}`],
    {
      stdio: 'inherit',
    },
  );
  return `origin/${branch}`;
}

const base = baseRef();
const dirty = process.argv.includes('--dirty');
let scope = 'all';
let reason = 'push to the default branch';
let packages;
let lintOnly = [];
let apiSuites = true;
let go = true;
let toolTests = true;
/** The scheduled run has no base, and always validates the audit eval. */
let auditEval = true;
/** Null: the console's whole suite, when it runs at all. */
let consoleFiles = null;

/**
 * The files the branch changes: committed, and with `--dirty` uncommitted and
 * untracked too. A rename counts as both its paths, so the old one reads as gone.
 */
function changedFiles() {
  const names = ['-c', 'core.quotePath=false', 'diff', '--name-only', '--no-renames'];
  if (!dirty)
    return git(...names, `${base}...HEAD`)
      .split('\n')
      .filter(Boolean);
  const since = git('merge-base', base, 'HEAD');
  const tracked = git(...names, since).split('\n');
  const untracked = git(
    '-c',
    'core.quotePath=false',
    'ls-files',
    '--others',
    '--exclude-standard',
  ).split('\n');
  return [...new Set([...tracked, ...untracked])].filter(Boolean);
}

function manifestChange(changed) {
  if (!changed.includes('package.json')) return undefined;
  const before = git('show', `${git('merge-base', base, 'HEAD')}:package.json`);
  const after = dirty ? readFileSync('package.json', 'utf8') : git('show', 'HEAD:package.json');
  return rootManifestChange(before, after);
}

/** The console's sources that read others from disk. */
function consoleReaders() {
  return git('ls-files', 'apps/web/src')
    .split('\n')
    .filter((file) => /\.tsx?$/.test(file) && existsSync(file))
    .filter((file) => readsFromDisk(readFileSync(file, 'utf8')));
}

if (base) {
  const changed = changedFiles();
  const sorted = classify(changed, { manifest: manifestChange(changed) });
  auditEval = auditEvalNeeded(changed);
  lintOnly = sorted.lintOnly;
  toolTests = toolTestsNeeded(changed, sorted.global);
  if (sorted.global.length > 0) {
    const { global } = sorted;
    reason = `a change outside every package: ${global.slice(0, 5).join(', ')}${global.length > 5 ? ', …' : ''}`;
  } else {
    scope = 'affected';
    go = goNeeded(changed);
    reason = `${changed.length} changed file(s) since ${base}`;
    // Turborepo counts uncommitted files as changed whatever TURBO_SCM_HEAD says.
    packages = turboPackages(['--affected'], { TURBO_SCM_BASE: base, TURBO_SCM_HEAD: 'HEAD' });
    packages = selectedPackages(packages, sorted.owners);
    consoleFiles = consoleFilesToFollow({
      changed,
      packages,
      readers: consoleReaders(),
      exists: existsSync,
    });
    if (packages.includes('@oppenheimer/api')) {
      const apiDirs = turboPaths(['--filter=@oppenheimer/api...']);
      apiSuites = apiSuitesNeeded(changed, apiDirs);
    }
  }
}
if (scope === 'all') packages = turboPackages([]);

packages.sort();
const images = Object.entries(IMAGES)
  .filter(([, pkg]) => packages.includes(pkg))
  .map(([app]) => app);
const filters = scope === 'all' ? '' : packages.map((name) => `--filter=${name}`).join(' ');

const outputs = {
  scope,
  packages: JSON.stringify(packages),
  filters,
  images: JSON.stringify(images),
  lint_only: JSON.stringify(lintOnly),
  api_suites: String(apiSuites),
  tool_tests: String(toolTests),
  go: String(go),
  audit_eval: String(auditEval),
  console_files: JSON.stringify(consoleFiles),
};

const summary = [
  `**Scope:** ${scope} (${reason})`,
  `**Packages (${packages.length}):** ${packages.join(', ') || 'none'}`,
  `**Images:** ${images.join(', ') || 'none'}`,
  ...(apiSuites ? [] : ['**API suites:** skipped; nothing that they check has changed']),
  ...(toolTests ? [] : ['**Tests of our tools:** skipped; nothing that they read has changed']),
].join('\n\n');
console.log(summary);

if (process.env.GITHUB_OUTPUT) {
  appendFileSync(
    process.env.GITHUB_OUTPUT,
    Object.entries(outputs)
      .map(([key, value]) => `${key}=${value}\n`)
      .join(''),
  );
}
if (process.env.GITHUB_STEP_SUMMARY) {
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## What this run covers\n\n${summary}\n`);
}
