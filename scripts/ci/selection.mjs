/**
 * What a changed file means for a CI run, by path alone. `affected.mjs` asks
 * Turborepo about every file a package owns; these are the files that no package
 * owns, or that count for more than the package they are in, of three kinds:
 *
 *   global     something every job relies on (the workflow, the lockfile,
 *              the Docker context, the CI scripts themselves): a full run,
 *              without the tests of our own tools where they read none of it
 *   lint-only  what the lint job runs or reads (a repo check, a hook of an
 *              agent's session, an eval's fixtures): changing one forces no
 *              full run, and selects no package that does not own it too
 *   owned      what a package's steps run or read outside that package:
 *              changing it selects each such package, as an edit inside it would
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
 * Our own tools, with all that their tests read: the practices, the review step,
 * the hooks of an agent's session, and what breaks a line to see whether a spec
 * notices. Those tests take minutes, so they wait for a change here. One that
 * reads anything else of the repository runs every time, in `check:practices`.
 */
const TOOL_PATHS = [
  /^\.agents\/hooks\//,
  /^\.claude\/(hooks\/|settings\.json$)/,
  // A test of the hooks starts these two.
  /^scripts\/(checks\/repo\/dependency-map|evals\/record)\.mjs$/,
  // A practice asks this one in which files no effect may be called.
  /^scripts\/checks\/frontend\/structure\/react-effects\.mjs$/,
  // The practices ask this one, as the import rules do, what a module of the API is.
  /^packages\/tsconfig\/depcruise\/api-modules\.cjs$/,
  /^scripts\/checks\/repo\/(practices|rules-held)(\.test)?\.mjs$/,
  /^scripts\/(practices|review)\//,
];

/** What ordinary work changes in those folders. The checks that run every time read it. */
const RECORDS = /^scripts\/practices\/(held|[a-z]+\/[a-z-]+\.ledger)\.json$/;

/** Whether this file is one of our tools, or something else that their tests start or read. */
export const isTool = (file) =>
  !RECORDS.test(file) && TOOL_PATHS.some((pattern) => pattern.test(file));

/**
 * Of what forces a full run (`GLOBAL_PATHS`), the files that decide the result of no test of a tool.
 * Whatever else forces one runs those tests, so a path that is missing here costs time and no proof.
 */
const NOT_READ_BY_TOOLS = [
  /^\.github\//,
  /^docker\//,
  /^\.dockerignore$/,
  // The practices and the hooks take the mark of a remark in the report from `run.mjs`.
  /^scripts\/ci\/(?!run\.mjs$)/,
];

/** Whether the tests of the tools have to run for these files, of which `global` force a full run. */
export const toolTestsNeeded = (changed, global) =>
  changed.some(isTool) ||
  global.some((file) => !NOT_READ_BY_TOOLS.some((pattern) => pattern.test(file)));

/**
 * The checks that a job other than lint runs, and each package whose steps run
 * them. One that names no package forces a full run. Every other file in
 * `scripts/checks/` is the lint job's.
 */
const CHECKS_OF_OTHER_JOBS = [
  // `First-load budgets` and `One copy of each React singleton`, two steps of the web app's.
  [/^scripts\/checks\/frontend\/(bundle-size|singletons)(\.test)?\.mjs$/, '@oppenheimer/web'],
  // `API document and client are current`. The client's, not the API's: the
  // plan runs it for the API only when `apiSuites` holds, which this file never sets.
  [/^scripts\/checks\/api\/client(\.test)?\.mjs$/, '@oppenheimer/api-client'],
  // `Backend public API` reads the declarations of every backend package.
  [/^scripts\/checks\/api\/public-api(\.test)?\.mjs$/],
];

const isCheckOfLint = (file) =>
  file.startsWith('scripts/checks/') && !CHECKS_OF_OTHER_JOBS.some(([re]) => re.test(file));

/**
 * Run or read by the lint job, which runs every time, beside the checks that
 * `isCheckOfLint` knows: the tools above, the scaffold, and the evals' cases. A change here forces no full run.
 * It selects the package that the file is in, if any, with all that depend on it
 * (the evals only for what they compile: `selectedPackages`), and those that
 * `OWNED_PATHS` has a row for.
 */
export const LINT_ONLY_PATHS = [
  ...TOOL_PATHS,
  /^scripts\/scaffold\//,
  /^knip\.backend\.json$/,
  /^scripts\/evals\//,
];

/**
 * What a package's steps run or read outside that package, and each package that
 * does. Without a row the branch that breaks such a step is green, and `main` is not.
 * Where Turborepo saves the result of the task that reads the file, the task's `inputs`
 * (`turbo.json` of the package) name it too, or even a full run replays the old result.
 * One has no row: the type check of `e2e` reads the console's `terminal-runtime.ts`
 * and what that imports, and a row would start the API's whole e2e suite for it.
 */
export const OWNED_PATHS = [
  ...CHECKS_OF_OTHER_JOBS,
  // Where there is no `.env`, the stack that the API's suites run against takes its values from this.
  [/^\.env\.example$/, '@oppenheimer/api'],
  // The API and the runner each have a test that looks up their error codes in this page.
  [/^apps\/docs\/docs\/errors\.md$/, '@oppenheimer/api', '@oppenheimer/runner'],
  // The API's spec on access logs runs each path that holds a secret through the map in this file.
  [/^apps\/web\/nginx\.conf$/, '@oppenheimer/api'],
  // Another spec of the API's holds that each metric which a dashboard or an alert names is there.
  [/^deploy\/dev\/monitoring\/(grafana|prometheus)\//, '@oppenheimer/api'],
  // The API reads what a person typed as the runner does, by the same cases.
  [/^apps\/runner\/.*\/typed-prompts\.json$/, '@oppenheimer/api'],
  // The console reads the agents' screens that the runner's detection is held to.
  [/^apps\/runner\/.*\/testdata\/screens\//, '@oppenheimer/web'],
  // The kit's theme says in code what these classes say in CSS.
  [/^apps\/mobile\/global\.css$/, '@oppenheimer/frontend-mobile'],
  // The test of the web design system asks the gallery whether it shows each component.
  [/^apps\/web-showcase\/src\//, '@oppenheimer/design-system-web'],
  // The test of the packages' import rules puts these manifests around its fixtures.
  [
    /^(apps\/mobile|packages\/(backend\/(core|ddd)|frontend\/[\w-]+|agents-sdk|shared))\/package\.json$/,
    '@oppenheimer/tsconfig',
  ],
  // A spec of the API's asks this test whether it still tries a rule that has no case there.
  [/^scripts\/checks\/api\/structure\.test\.mjs$/, '@oppenheimer/api'],
  // The type check of `e2e` reads these by their path, so nothing in its manifest says so.
  [
    /^packages\/shared\/src\/sessions\/(question-keys|question-picker|zcode-question|terminal-cells)\.ts$/,
    '@oppenheimer/e2e',
  ],
];

const EVALS = '@oppenheimer/evals';

/**
 * What the evals' own typecheck reads (`scripts/evals/tsconfig.json`): their
 * TypeScript and the package's two config files, outside the folders a graded
 * agent is given. The lint job reads these too, as it does the rest of the folder.
 */
const EVALS_COMPILED =
  /^scripts\/evals\/(?!.*\/(cases|base|hidden)\/)(.+\.ts|package\.json|tsconfig\.json)$/;

/**
 * Sorts the changed files. `global` is the files that force a full run,
 * `owners` the packages that the owned files select, `lintOnly` the files that
 * the lint job reads and that force no full run. `manifest` is what the root
 * package.json's edit amounts to (`rootManifestChange`); without it the edit is
 * global.
 */
export function classify(changed, { manifest = 'global' } = {}) {
  const isLintOnly = (file) =>
    file === 'package.json'
      ? manifest === 'lint-only'
      : isCheckOfLint(file) || LINT_ONLY_PATHS.some((re) => re.test(file));
  const global = [];
  const lintOnly = [];
  const owners = new Set();
  for (const file of changed) {
    const [, ...readers] = OWNED_PATHS.find(([re]) => re.test(file)) ?? [];
    if (EVALS_COMPILED.test(file)) readers.push(EVALS);
    for (const reader of readers) owners.add(reader);
    if (isLintOnly(file)) lintOnly.push(file);
    if (readers.length > 0 || isLintOnly(file)) continue;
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
 * Root scripts whose edit needs the lint job alone: the repo checks and the
 * design-system lint, which it then runs, and the evals, which a person runs. The
 * checks left out, and `test:practices`, run only in the test job, with the web
 * app, or for a change of one of our tools. An edit of the script alone would start
 * none of them, so it forces a full run.
 */
const LINT_ONLY_SCRIPT =
  /^(eval:|lint:design$|check:(?!(bundle|hooks|public-api|singletons|tests-prove)$))/;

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
 * What the frontend audit eval's `validate.mjs` runs: its cases, the checks
 * it holds them to, and the scripts that make its worktree. The console's code
 * moving under a case is caught by the scheduled run on main.
 */
const AUDIT_PATHS = [
  /^scripts\/evals\/frontend-audit\//,
  /^scripts\/evals\/support\/(eval-checkout|hide-evals|run|worktree)\.mjs$/,
  /^\.agents\/hooks\/(branch|file-kinds|is-main)\.mjs$/,
  /^scripts\/checks\/frontend\/(structure|react-compiler)\.mjs$/,
  /^scripts\/checks\/frontend\/structure\/[\w-]+\.mjs$/,
  /^scripts\/lib\/(check|checkout|rule-check|source-file|text)\.mjs$/,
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

/** The outputs that `affected.mjs` wrote, a `name=value` on each line, as `plan.mjs` takes them. */
export function selectionIn(written) {
  const outputs = Object.fromEntries(
    written
      .split('\n')
      .filter(Boolean)
      .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]),
  );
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
