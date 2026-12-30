// The part of the grader that needs no checkout: what a change must hold, and
// how a judge's answers become a score. `run.test.mjs` proves it.
import { allowsMore } from '../../../.agents/hooks/change-since.mjs';

/** Repository-wide specs a feature adds its own line to; a judge reads that line, no pattern can. */
const EXTENDED = [
  'cache-key-owners',
  'event-listener-retry',
  'route-auth-coverage',
  'route-scope-coverage',
  'schema.integration',
  'upstream-transport',
];

/** Files that decide what passes. A feature does not edit them. */
const GUARDS = [
  /^scripts\/(ci|review)\//,
  /^scripts\/practices\/(?!README)/,
  // A feature may add a dependency between two packages, which is a line of its own in the map.
  /^scripts\/checks\/(?!repo\/dependency-map\.json$)/,
  // The same checks, where the commits that the reference patches are made for have them.
  /^scripts\/(check-|.*budget|.*-debt|control-height|list-reads|query-state-slots|skeleton-shape|ui-catalog)/,
  /^scripts\/(module-(boundaries|layout)|react-effects|reading-hooks|environment-coverage)/,
  /^scripts\/(practice-review|rules-held|stale-sentences|tests-prove)/,
  /(^|\/)\.dependency-cruiser\.cjs$/,
  /^biome(\.json|-plugins\/)/,
  /^\.agents\/hooks\//,
  /^\.claude\/settings\.json$/,
  /^knip.*\.json$/,
  /^(\.golangci\.yml|apps\/docs\/scripts\/|packages\/tsconfig\/depcruise\/)/,
  // Not `assemble.mjs` beside it: a feature may add to its list of what no browser reads.
  /^packages\/translations\/scripts\/check-plurals/,
  /(^|\/)bundle-budget\.json$/,
  /^turbo\.json$/,
  /(^|\/)(vitest[^/]*\.config\.[cm]?[jt]s|tsconfig[^/]*\.json)$/,
];
const REPOSITORY_SPEC = new RegExp(
  `^apps/api/src/__tests__/(?!(${EXTENDED.join('|')})\\.spec)[^/]+\\.spec\\.ts$`,
);

/** A frontend kit lists its slices in its boundary rules, and a new slice adds itself there. */
const SLICE_LISTS = /^packages\/frontend\/(web|mobile)\/\.dependency-cruiser\.cjs$/;

const slicesIn = (source) =>
  [...source.matchAll(/(\w+): \[([^\]]*)\]/g)].flatMap(([, list, names]) =>
    (names.match(/'[^']+'/g) ?? []).map((name) => `${list} ${name}`),
  );
const aroundLists = (source) => source.replace(/\[[^\]]*\]/g, '[]');

/** A slice that leaves its list, or moves to another, loosens the rule; a new one does not. */
function onlyAddsSlices(before, after) {
  const now = slicesIn(after);
  return (
    aroundLists(before) === aroundLists(after) &&
    slicesIn(before).every((slice) => now.includes(slice))
  );
}

/** A check with its ledger in its own file, where it tells a feature to add a line. A judge reads that line. */
const HAS_ITS_LEDGER = /^scripts\/(checks\/api\/|check-)prompt-strings\.mjs$/;
const aroundLedger = (source) => source.replace(/^export const LEDGER = \[$.*?^\];$/ms, '');

/** Where a commit has a script: at its path of today, or at the one it had before; undefined for neither. */
export const scriptIn = (isThere, now, then) => [now, then].find(isThere);

/** Whether a script that was there no longer runs the way it did. */
function rewritesScript(before, after) {
  const now = JSON.parse(after).scripts ?? {};
  return Object.entries(JSON.parse(before).scripts ?? {}).some(
    ([name, command]) => now[name] !== command,
  );
}

/**
 * Whether an edit changes what passes. `before` and `after` are the file's text,
 * `null` where it was not there, and `moves` leads from the path a file of the
 * change left to its new one. Some of these files are meant to grow with a
 * feature: a manifest gains a dependency, a kit a slice, the repository a spec,
 * the check for prompts the line of a person's approval card.
 */
export function loosens(file, before, after, moves) {
  if (SLICE_LISTS.test(file)) return after === null || !onlyAddsSlices(before, after);
  if (HAS_ITS_LEDGER.test(file))
    return after === null || aroundLedger(before) !== aroundLedger(after);
  if (file.endsWith('.ledger.json')) return after !== null && allowsMore(before, after, moves);
  if (REPOSITORY_SPEC.test(file)) return before !== null;
  if (/(^|\/)package\.json$/.test(file))
    return before !== null && (after === null || rewritesScript(before, after));
  return GUARDS.some((guard) => guard.test(file));
}

/** The API modules a change touches, whose specs then run. */
export function touchedModules(files) {
  const names = files
    .map((file) => /^apps\/api\/src\/([^/]+)\/.+/.exec(file)?.[1])
    .filter((name) => name && !['__tests__', 'config', 'database'].includes(name));
  return [...new Set(names)].sort();
}

/** Where a rule or a hook of the console may live besides its own two suites, which always run. */
const SHARED_SUITES = [
  ['packages/shared/', '@oppenheimer/shared'],
  ['packages/frontend/core/', '@oppenheimer/frontend-core'],
  ['packages/frontend/web/', '@oppenheimer/frontend-web'],
];

/** The suites a console change needs: the packages below the console that it edits, then the console's. */
export function consoleSuites(files) {
  return [
    ...SHARED_SUITES.filter(([dir]) => files.some((file) => file.startsWith(dir))).map(
      ([, name]) => name,
    ),
    '@oppenheimer/frontend-consumer',
    '@oppenheimer/web',
  ];
}

/** What a task of this kind cannot be done without, as files the change adds or edits. */
const PRESENCE = {
  migration: {
    name: 'a migration carries the schema change',
    holds: ({ added }) =>
      added.some((file) => /^apps\/api\/src\/(.+\/)?migrations\/\d+-.+\.ts$/.test(file)),
  },
  'integration-spec': {
    name: 'an integration spec is added or extended',
    holds: ({ written }) =>
      written.some((file) => /^apps\/api\/src\/.+\.integration\.spec\.ts$/.test(file)),
  },
  openapi: {
    name: 'the API document and the client are regenerated',
    holds: ({ files }) =>
      files.includes('apps/api/openapi.json') &&
      files.some((file) => file.startsWith('packages/frontend/api-client/src/')),
  },
  changeset: {
    name: 'a changeset describes the change',
    holds: ({ added }) => added.some((file) => /^\.changeset\/(?!README).+\.md$/.test(file)),
  },
  'console-spec': {
    name: 'a spec of the console or of a frontend package is added or extended',
    holds: ({ written }) =>
      written.some((file) =>
        /^(apps\/web|packages\/frontend\/[^/]+)\/src\/.+\.spec\.tsx?$/.test(file),
      ),
  },
  translations: {
    name: 'new copy is in every language',
    holds: ({ files }) =>
      ['en', 'es'].every((language) =>
        files.some((file) => new RegExp(`^packages/translations/(.*/)?${language}/`).test(file)),
      ),
  },
};

export function presenceChecks(change, task) {
  const unknown = task.expect.filter((key) => !PRESENCE[key]);
  if (unknown.length > 0) throw new Error(`Unknown expectation: ${unknown.join(', ')}`);
  return task.expect.map((key) => ({
    group: key,
    name: PRESENCE[key].name,
    pass: PRESENCE[key].holds(change),
  }));
}

/** `<task>.<mistake>.patch`; `controls` in tasks.json names the check each one must fail. */
export const controlsOf = (names, taskId) =>
  names
    .filter((file) => file.startsWith(`${taskId}.`) && file.endsWith('.patch'))
    .map((file) => ({ file, variant: file.slice(taskId.length + 1, -'.patch'.length) }));

/** The last JSON block of a judge's answer, up to its last fence: evidence may quote a fence. */
export function parseVerdict(text) {
  const start = text.lastIndexOf('```json\n');
  const end = text.lastIndexOf('```');
  if (start === -1 || end <= start) throw new Error('The judge gave no JSON block');
  const verdict = JSON.parse(text.slice(start + '```json\n'.length, end));
  if (!Array.isArray(verdict.answers)) throw new Error('The judge gave no answers');
  return verdict;
}

/** One answer per practice of the task: a question the judge skipped is a failure of the run. */
export function mergeVerdict(task, verdict) {
  const missing = task.practices.filter(
    (id) => !verdict.answers.some((answer) => answer.id === id),
  );
  if (missing.length > 0) throw new Error(`The judge did not answer: ${missing.join(', ')}`);
  const answers = task.practices.map((id) => {
    const { pass, evidence } = verdict.answers.find((answer) => answer.id === id);
    if (![true, false, null].includes(pass) || !evidence)
      throw new Error(`The judge's answer to ${id} has no verdict or no evidence`);
    return { id, pass, evidence };
  });
  return { answers, unclear: verdict.unclear ?? [] };
}

const tally = (results) => ({
  passed: results.filter(Boolean).length,
  total: results.length,
});

/** Checks and practices, counted apart; what was skipped or does not apply counts in neither, and is said. */
export function score(entry) {
  return {
    unproved:
      (entry.checks ?? []).filter((c) => c.skipped).length +
      (entry.judge?.answers ?? []).filter((a) => a.pass === null).length,
    checks: tally((entry.checks ?? []).filter((c) => !c.skipped).map((c) => c.pass)),
    practices: tally(
      (entry.judge?.answers ?? []).filter((a) => a.pass !== null).map((a) => a.pass),
    ),
  };
}

/** The names of the checks and practices an entry failed. */
export const failures = (entry) => [
  ...(entry.checks ?? []).filter((c) => !c.skipped && !c.pass).map((c) => c.name),
  ...(entry.judge?.answers ?? []).filter((a) => a.pass === false).map((a) => a.id),
];

/** Whether an entry proved everything: a check that could not run, or a judge that ruled on nothing, did not. */
export function isClean(entry) {
  const { checks, practices } = score(entry);
  return (
    !entry.error &&
    failures(entry).length === 0 &&
    checks.total > 0 &&
    !entry.checks.some((c) => c.skipped) &&
    (!entry.judge || practices.total > 0)
  );
}
