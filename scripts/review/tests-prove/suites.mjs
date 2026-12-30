import { existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import { specsImporting, specsReaching } from './reach.mjs';
import { hasBuild, packageOf } from './workspace.mjs';

/** Which specs are worth running for a changed file, and with which package's config. */

/** Specs to run for a file, the fewest calls away first: in its own package, and in one that uses it. */
const NEAREST_SPECS = { own: 12, other: 6 };
const INTEGRATION = /\.integration\.spec\.tsx?$/;
const NEEDS_MORE = /\.e2e\.spec\.tsx?$/;
const APPLICATION = /\/app\.module\.ts$/;
/** The mapper beside it turns one shape into another, with no database. */
const REPOSITORY = /\/database\/(?!.*\.mapper\.ts$)/;
const DOMAIN = /\/domain\//;

export const isIntegration = (spec) => INTEGRATION.test(spec);

/** A unit spec fakes the database, so what a repository does is Postgres's to judge. */
export const isForIntegration = ({ kind, of }) =>
  kind === 'sql' || kind === 'query' || (REPOSITORY.test(of.path) && of.specs.some(isIntegration));

/** A rule in `domain/` is proved beside it: an integration spec that happens to notice is no proof. */
export const isDomain = ({ of }) => DOMAIN.test(of.path);

/**
 * A spec that boots the whole application imports every file of it. It counts for the
 * files of its own module only, with the modules inside it: the others would take
 * minutes to say nothing.
 */
export function specsFor(imports, file, lines) {
  const direct = specsReaching(imports, file, lines, APPLICATION);
  const application = [...imports.texts.keys()].find((path) => APPLICATION.test(path));
  const booting = specsImporting(imports, application, moduleOf(file));
  return [...new Set([...direct, ...booting])].filter((spec) => !NEEDS_MORE.test(spec));
}

/** `apps/api/src/tasks` for any file below it. */
const moduleOf = (file) => /^.*?\/src\/[^/]+/.exec(file)?.[0];

/** One suite for each package whose specs reach a changed file, its own first. */
export function suitesOf(workspace, files, { integration }) {
  const suites = new Map();
  for (const { file, specs } of files) {
    for (const spec of specs) {
      const needsServers = isIntegration(spec);
      if (needsServers && !integration) continue;
      const { dir } = packageOf(workspace, spec);
      const settings = join(
        dir,
        needsServers ? 'vitest.integration.config.ts' : 'vitest.config.ts',
      );
      if (!suites.has(settings)) {
        // A package may run its specs with no settings, as the kit of the phone app does.
        const config = existsSync(settings) ? settings : undefined;
        suites.set(settings, {
          path: relative(workspace.root, config ?? dir),
          packageDir: dir,
          config,
          isIntegration: needsServers,
          specsOf: new Map(),
        });
      }
      const { specsOf } = suites.get(settings);
      const nearer = specsOf.get(file) ?? [];
      const most = file.startsWith(`${dir}/`) ? NEAREST_SPECS.own : NEAREST_SPECS.other;
      if (nearer.length < most) specsOf.set(file, [...nearer, spec]);
    }
  }
  const holds = ({ packageDir }) => files.some(({ file }) => file.startsWith(`${packageDir}/`));
  return [...suites.values()]
    .map((suite) => ({ ...suite, count: new Set([...suite.specsOf.values()].flat()).size }))
    .sort((a, b) => a.isIntegration - b.isIntegration || holds(b) - holds(a) || a.count - b.count);
}

/** Packages served from their source: what the branch changed, and what is not built. */
export function servedFromSource(workspace, files) {
  return workspace.packages
    .filter(({ dir }) => !hasBuild(dir) || files.some(({ file }) => file.startsWith(`${dir}/`)))
    .map(({ dir }) => dir);
}
