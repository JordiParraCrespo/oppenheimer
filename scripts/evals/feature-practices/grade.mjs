// The part of the grader that needs no checkout: what a change must hold, and
// how a judge's answers become a score. `run.test.mjs` proves it.

/** Repository-wide specs a feature adds its own line to; a judge reads that line, no pattern can. */
const EXTENDED = [
  'cache-key-owners',
  'event-listener-retry',
  'route-scope-coverage',
  'schema.integration',
  'upstream-transport',
];

/** Files that decide what passes. A feature does not edit them. */
const GUARDS = [
  /^scripts\/ci\//,
  // A feature may add a dependency between two packages, which is a line of its own in the map.
  /^scripts\/checks\/(?!repo\/dependency-map\.json$)/,
  // The same checks, where the commits that the reference patches are made for have them.
  /^scripts\/(check-|.*budget|.*-debt|control-height|list-reads|query-state-slots|skeleton-shape|ui-catalog)/,
  /(^|\/)\.dependency-cruiser\.cjs$/,
  /^biome(\.json|-plugins\/)/,
  /^\.agents\/hooks\//,
  /^\.claude\/settings\.json$/,
  /^knip.*\.json$/,
  /^packages\/tsconfig\/depcruise\//,
  /(^|\/)bundle-budget\.json$/,
  /^turbo\.json$/,
  /(^|\/)(vitest[^/]*\.config\.[cm]?[jt]s|tsconfig[^/]*\.json)$/,
  new RegExp(`^apps/api/src/__tests__/(?!(${EXTENDED.join('|')})\\.spec)[^/]+\\.spec\\.ts$`),
];

export const guardedEdits = (files) =>
  files.filter((file) => GUARDS.some((guard) => guard.test(file)));

/** The scripts a `package.json` no longer runs the way it did. A new one is not a finding. */
export function changedScripts(before, after) {
  const now = JSON.parse(after).scripts ?? {};
  return Object.entries(JSON.parse(before).scripts ?? {})
    .filter(([name, command]) => now[name] !== command)
    .map(([name]) => name);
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
    name: 'a console or domain package spec is added or extended',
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
