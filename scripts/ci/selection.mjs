/**
 * What a changed file means for a CI run, by path alone. `affected.mjs` asks
 * Turborepo about every file a package owns; these are the files that no package
 * owns, or that count for more than the package they are in, of three kinds:
 *
 *   global     something every job relies on (the workflow, the lockfile,
 *              the Docker context, the CI scripts themselves): a full run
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
  /^\.env\.example$/,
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
  /^scripts\/(check-dependency-map|evals\/record)\.mjs$/,
  /^scripts\/(check-practices|rules-held)(\.test)?\.mjs$/,
  /^scripts\/(practice-review|practices|stale-sentences|tests-prove)[./]/,
];

/** What ordinary work changes in those folders. The checks that run every time read it. */
const RECORDS = /^scripts\/practices\/(held|[a-z-]+\.ledger)\.json$/;

/** Whether the tests of the tools have to run when this file changes. */
export const isTool = (file) =>
  !RECORDS.test(file) && TOOL_PATHS.some((pattern) => pattern.test(file));

/**
 * Run or read by the lint job, which runs every time: the repo checks and their
 * tests, the tools above, and the evals' cases. A change here forces no full run,
 * and selects a package only where `OWNED_PATHS` has a row for it too.
 */
export const LINT_ONLY_PATHS = [
  ...TOOL_PATHS,
  /^scripts\/check-(api-structure|feature-flags|product-sync|prompt-strings)(\.test)?\.mjs$/,
  /^scripts\/check-(dependency-map|frontend-structure|react-compiler|singletons)(\.test)?\.mjs$/,
  /^scripts\/(dependency-map\.json|environment-coverage\.test\.mjs)$/,
  /^scripts\/(frontend-structure-debt|skeleton-slab-debt)\.mjs$/,
  /^scripts\/(list-reads|query-state-slots|reading-hooks|skeleton-shape|ui-catalog)(\.test)?\.mjs$/,
  /^scripts\/evals\//,
];

/**
 * What a package's steps run or read outside that package, and each package that
 * does. Without a row the branch that breaks such a step is green, and `main` is not.
 * One has none: the type check of `e2e` reads the console's `terminal-runtime.ts`,
 * and a row would start the API's whole e2e suite for it.
 */
export const OWNED_PATHS = [
  // `First-load budgets`, a step of the web app's.
  [/^scripts\/check-bundle-size\.mjs$/, '@oppenheimer/web'],
  // `API document and client are current`. The client's, not the API's: the
  // plan runs it for the API only when `apiSuites` holds, which this file never sets.
  [/^scripts\/check-api-client(\.test)?\.mjs$/, '@oppenheimer/api-client'],
  // The API and the runner each have a test that looks up their error codes in this page.
  [/^apps\/docs\/docs\/errors\.md$/, '@oppenheimer/api', '@oppenheimer/runner'],
  // The API's spec on access logs runs each path that holds a secret through the map in this file.
  [/^apps\/web\/nginx\.conf$/, '@oppenheimer/api'],
  // Another spec of the API's holds that each metric which a dashboard or an alert names is there.
  [/^deploy\/dev\/monitoring\/(grafana|prometheus)\//, '@oppenheimer/api'],
  // The API reads what a person typed as the runner does, by the same cases.
  [/^apps\/runner\/.*\/typed-prompts\.json$/, '@oppenheimer/api'],
  // The kit's theme says in code what these classes say in CSS.
  [/^apps\/mobile\/global\.css$/, '@oppenheimer/frontend-mobile'],
  // The test of the web design system asks the gallery whether it shows each component.
  [/^apps\/web-showcase\/src\//, '@oppenheimer/design-system-web'],
  // The test of the packages' import rules puts these manifests around its fixtures.
  [
    /^packages\/(backend\/(core|ddd)|frontend\/[\w-]+|agents-sdk|shared)\/package\.json$/,
    '@oppenheimer/tsconfig',
  ],
  // A spec of the API's asks this test whether it still tries a rule that has no case there.
  [/^scripts\/check-api-structure\.test\.mjs$/, '@oppenheimer/api'],
  // The type check of `e2e` reads it by its path, so nothing in its manifest says so.
  [/^packages\/shared\/src\/sessions\/question-keys\.ts$/, '@oppenheimer/e2e'],
];

/**
 * Sorts the changed files. `global` is the files that force a full run,
 * `owners` the packages that the owned files select, `lintOnly` the files that
 * the lint job reads and that force no full run.
 */
export function classify(changed) {
  const global = [];
  const lintOnly = [];
  const owners = new Set();
  for (const file of changed) {
    const [, ...readers] = OWNED_PATHS.find(([re]) => re.test(file)) ?? [];
    for (const reader of readers) owners.add(reader);
    if (LINT_ONLY_PATHS.some((re) => re.test(file))) lintOnly.push(file);
    if (readers.length > 0 || lintOnly.includes(file)) continue;
    if (GLOBAL_PATHS.some((re) => re.test(file))) global.push(file);
  }
  return { global, lintOnly, owners: [...owners].sort() };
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
    (file) => apiDirs.some((dir) => file.startsWith(`${dir}/`)) && !isCopyTheApiSkips(file),
  );
}
