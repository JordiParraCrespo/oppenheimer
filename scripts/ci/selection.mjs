/**
 * What a changed file means for a CI run, by path alone. `affected.mjs` asks
 * Turborepo about every file a package owns; these are the files no package
 * owns, sorted into three kinds:
 *
 *   global     something every job relies on (the workflow, the lockfile,
 *              the Docker context, the CI scripts themselves): a full run
 *   lint-only  a repo check the lint job runs whatever the diff, or an eval's
 *              fixtures: changing one selects no package
 *   owned      a root script that only one package's step runs: changing it
 *              selects that package, as an edit inside it would
 *
 * A path in none of them is left to Turborepo, which ignores what it does not
 * attribute to a package.
 */

/**
 * Paths outside every package that can still break any of them. Turbo does
 * not attribute these to a package, so a change here means a full run.
 */
export const GLOBAL_PATHS = [
  /^\.github\//,
  /^docker\//,
  /^\.dockerignore$/,
  /^turbo\.json$/,
  /^package\.json$/,
  /^pnpm-lock\.yaml$/,
  /^pnpm-workspace\.yaml$/,
  /^\.npmrc$/,
  /^biome\.json$/,
  /^biome-plugins\//,
  /^tsconfig\.base\.json$/,
  /^scripts\//,
  /^go\.work/,
  /^\.golangci\.yml$/,
];

/**
 * Under `scripts/`, but read only by the lint job, which runs every time:
 * the repo checks and their tests, and the evals' cases. A change here runs
 * lint and selects nothing else.
 */
export const LINT_ONLY_PATHS = [
  /^scripts\/check-(api-structure|feature-flags|product-sync|prompt-strings)(\.test)?\.mjs$/,
  /^scripts\/check-(frontend-structure|react-compiler|singletons)(\.test)?\.mjs$/,
  /^scripts\/check-(api-module-graph|changesets|comments|duplication)(\.test)?\.mjs$/,
  /^scripts\/(module-layout|nested-ternaries|query-state-slots|react-effects|skeleton-shape|skeleton-slab-debt|ui-catalog)(\.test)?\.mjs$/,
  /^scripts\/(control-heights|control-height-debt|list-reads)(\.test)?\.mjs$/,
  /^scripts\/duplication-budget\.json$/,
  /^knip\.backend\.json$/,
  /^scripts\/evals\//,
];

/** Root scripts that one package's step runs, and that package. */
export const OWNED_PATHS = [
  // `First-load budgets`, a step of the web app's.
  [/^scripts\/check-bundle-size\.mjs$/, '@oppenheimer/web'],
  // A runner test holds the runner's codes to this page.
  [/^apps\/docs\/docs\/errors\.md$/, '@oppenheimer/runner'],
  // Read by the API's own tests and by the stack its suites run against.
  [/^\.env\.example$/, '@oppenheimer/api'],
  // `API document and client are current`. The client's, not the API's: the
  // plan runs it for the API only when `apiSuites` holds, which this file never sets.
  [/^scripts\/check-api-client(\.test)?\.mjs$/, '@oppenheimer/api-client'],
];

const EVALS = '@oppenheimer/evals';

/**
 * What the evals' own typecheck reads (`scripts/evals/tsconfig.json`): their
 * TypeScript and the package's two config files, outside the folders a graded
 * agent is given. Tried before `LINT_ONLY_PATHS`, which has the rest of them.
 */
const EVALS_COMPILED =
  /^scripts\/evals\/(?!.*\/(cases|base|hidden)\/)(.+\.ts|package\.json|tsconfig\.json)$/;

/**
 * Sorts the changed files. `global` is the files that force a full run,
 * `owners` the packages the owned scripts select, `lintOnly` the files that
 * select nothing. `manifest` is what the root package.json's edit amounts to
 * (`rootManifestChange`); without it the edit is global.
 */
export function classify(changed, { manifest = 'global' } = {}) {
  const global = [];
  const lintOnly = [];
  const owners = new Set();
  for (const file of changed) {
    if (file === 'package.json' && manifest === 'lint-only') {
      lintOnly.push(file);
      continue;
    }
    if (EVALS_COMPILED.test(file)) {
      owners.add(EVALS);
      continue;
    }
    if (LINT_ONLY_PATHS.some((re) => re.test(file))) {
      lintOnly.push(file);
      continue;
    }
    const owned = OWNED_PATHS.find(([re]) => re.test(file));
    if (owned) {
      owners.add(owned[1]);
      continue;
    }
    if (GLOBAL_PATHS.some((re) => re.test(file))) global.push(file);
  }
  return { global, lintOnly, owners: [...owners].sort() };
}

/**
 * The packages a run covers: Turborepo's, and the owners `classify` named.
 * Turborepo counts every file under `scripts/evals/` as the evals package's,
 * cases included, so the evals stay only for code they compile: their own, the
 * SDK's, or the API's, which every other package they import is a dependency of.
 */
export function selectedPackages(affected, owners) {
  const packages = new Set([...affected, ...owners]);
  const compiled = ['@oppenheimer/api', '@oppenheimer/evals-sdk'].some((name) =>
    packages.has(name),
  );
  if (!owners.includes(EVALS) && !compiled) packages.delete(EVALS);
  return [...packages];
}

/**
 * Root scripts no job but lint runs, whatever the diff: the repo checks, and
 * the evals run by hand. The three left out run only with the web app, or in
 * the test job.
 */
const LINT_ONLY_SCRIPT = /^(eval:|check:(?!bundle$|public-api$|singletons$))/;

/**
 * What an edit to the root package.json means: `lint-only` when all that
 * changed is scripts that only the lint job, or a person, runs; `global` for
 * anything else (a dependency, an override, a script other jobs call).
 */
export function rootManifestChange(before, after) {
  const { scripts: was = {}, ...restBefore } = JSON.parse(before);
  const { scripts: is = {}, ...restAfter } = JSON.parse(after);
  if (JSON.stringify(restBefore) !== JSON.stringify(restAfter)) return 'global';
  const edited = Object.keys({ ...was, ...is }).filter((name) => was[name] !== is[name]);
  return edited.every((name) => LINT_ONLY_SCRIPT.test(name)) ? 'lint-only' : 'global';
}

/**
 * What the frontend audit eval's `--validate` runs: its cases, and the checks
 * it holds them to. The console's code moving under a case is caught by the
 * scheduled run on main.
 */
const AUDIT_PATHS = [
  /^scripts\/evals\/frontend-audit\//,
  /^scripts\/(check-frontend-structure|check-react-compiler)\.mjs$/,
  /^scripts\/(list-reads|query-state-slots|skeleton-shape|skeleton-slab-debt)\.mjs$/,
  /^scripts\/(module-layout|nested-ternaries|react-effects)\.mjs$/,
  /^apps\/web\/\.dependency-cruiser\.cjs$/,
  /^packages\/tsconfig\/depcruise\//,
  /^packages\/frontend\/design-system\/web\/oxlint\.design\.json$/,
  /^biome\.json$/,
  /^biome-plugins\//,
];

export function auditEvalNeeded(changed) {
  return changed.some((file) => AUDIT_PATHS.some((re) => re.test(file)));
}

const CONSOLE = '@oppenheimer/web';
const CONSOLE_SOURCE = 'apps/web/src/';

/**
 * The files whose reach decides which of the console's tests run, or null for
 * the whole suite: when any other package is selected (what the console
 * imports of it is a built `dist/`, which no import leads back from), when a
 * file outside `src/` changed (its config, its dependencies), or when one is
 * gone (nothing imports it any more, so nothing leads to it).
 *
 * @param {string[]} readers  sources that read files from disk rather than
 *   import them: always included, since no import says what they depend on
 */
export function consoleFilesToFollow({ changed, packages, readers, exists }) {
  if (packages.length !== 1 || packages[0] !== CONSOLE) return null;
  const own = changed.filter((file) => file.startsWith('apps/web/'));
  if (own.length === 0) return null;
  if (!own.every((file) => file.startsWith(CONSOLE_SOURCE) && exists(file))) return null;
  return [...new Set([...own, ...readers])];
}

/** Whether a source reads files itself, so its imports do not say what it depends on. */
export function readsFromDisk(source) {
  return /['"](node:)?(fs|fs\/promises|child_process)['"]|import\.meta\.glob|\?raw['"]/.test(
    source,
  );
}

/** The namespaces the API renders (email copy, problem documents); the rest is the browsers'. */
export const API_NAMESPACES = ['emails', 'errors'];

/**
 * Translation copy the API never reads: a namespace file of another area, or
 * a catalog assembled from the namespaces (whose own files say which changed).
 */
export function isCopyTheApiSkips(file) {
  const match = /^packages\/translations\/[a-z]{2}\/([A-Za-z]+)\.json$/.exec(file);
  if (!match) return false;
  if (match[1] === 'index' || match[1] === 'browser') return true;
  return !API_NAMESPACES.includes(match[1]);
}

/**
 * Whether the API's integration and e2e suites have anything to check: a
 * changed file in the API or a package it depends on (`apiDirs`), other than
 * copy it never reads. `@oppenheimer/api` depends on the translations for its
 * emails, so without this a change to the console's copy alone would run both.
 */
export function apiSuitesNeeded(changed, apiDirs) {
  return changed.some(
    (file) =>
      file === '.env.example' ||
      (apiDirs.some((dir) => file.startsWith(`${dir}/`)) && !isCopyTheApiSkips(file)),
  );
}

/**
 * Everything the Go job reads: the modules, the settings that build and lint
 * them, and what the runner's tests read outside them, the errors page and the
 * link protocol's schema and samples. A change to `packages/shared` reaches Go
 * only through that schema and the files generated into `apps/runner`; all are
 * committed and checked, so they are in the diff.
 */
const GO_INPUTS = [
  /^apps\/runner\//,
  /^packages\/go\//,
  /^e2e\/netsim\//,
  /^go\.work/,
  /^\.golangci\.yml$/,
  /^apps\/docs\/docs\/errors\.md$/,
  /^packages\/shared\/protocol-schema\//,
];

/** Whether the Go job has anything to say about the changed files. */
export function goNeeded(changed) {
  return changed.some((file) => GO_INPUTS.some((re) => re.test(file)));
}
