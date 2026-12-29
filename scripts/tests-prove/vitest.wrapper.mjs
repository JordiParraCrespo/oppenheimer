import { createHash } from 'node:crypto';
import { globSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfigFromFile } from 'vite';
import { moduleCacheOf } from './module-cache.mjs';
import { readWorkspace, sourceBehind, specifiersIn } from './workspace.mjs';

/**
 * The package's own Vitest config, plus what a break needs: the served text
 * instead of the file's, the source of a workspace package instead of a build
 * that does not have the branch's change, and the probe that records which test
 * runs which line. Vitest loads this file in the lane's own process, so the lane
 * hands it the texts through `globalThis.testsProve`.
 */

const HERE = dirname(fileURLToPath(import.meta.url));
const lane = globalThis.testsProve;
const workspace = readWorkspace(lane.root);
const own = lane.config
  ? await loadConfigFromFile({ command: 'serve', mode: 'test' }, lane.config)
  : { config: {}, dependencies: [] };

const isServed = (source) => lane.fromSource.some((dir) => source.startsWith(`${dir}/`));

/** What shapes the text of every module and is written in none: plugin settings, compiler options. */
const settings = createHash('sha1');
for (const path of own.dependencies) settings.update(readFileSync(path));
for (const dir of [lane.root, ...workspace.packages.map((one) => one.dir)]) {
  for (const name of globSync('tsconfig*.json', { cwd: dir })) {
    settings.update(readFileSync(join(dir, name)));
  }
}
const settingsKey = settings.digest('hex');

/**
 * The cache keeps a module with the files its imports led to written into it, and
 * Vitest's own key knows only its text. So the key says where they lead now: a
 * file moves, or a package is served from its source in one run and from its build
 * in the next. A file with a break in it is never kept.
 */
function cacheKeyOf({ id, sourceCode }) {
  const importer = id.split('?')[0];
  if (lane.changed.includes(importer)) return false;
  const leads = specifiersIn(sourceCode).map((specifier) => {
    const source = sourceBehind(workspace, specifier, importer);
    return source && [source, isServed(source)];
  });
  return JSON.stringify([settingsKey, leads]);
}

const plugin = {
  name: 'tests-prove',
  enforce: 'pre',
  resolveId(specifier, importer) {
    if (!importer || specifier.startsWith('.')) return null;
    const source = sourceBehind(workspace, specifier, importer.split('?')[0]);
    return source && isServed(source) ? source : null;
  },
  load(id) {
    return lane.texts.get(id.split('?')[0]) ?? null;
  },
  // Vitest 3, which the phone app is on, keeps no modules and so asks for no key.
  configureVitest({ defineCacheKeyGenerator }) {
    defineCacheKeyGenerator?.(cacheKeyOf);
  },
};

const test = own.config.test ?? {};

export default {
  ...own.config,
  plugins: [plugin, ...(own.config.plugins ?? [])],
  test: {
    ...test,
    cache: false,
    // What did not change is transformed once for every lane, and for the next run.
    fsModuleCache: true,
    fsModuleCachePath: moduleCacheOf(lane.root),
    setupFiles: [join(HERE, 'probe.mjs'), ...[test.setupFiles ?? []].flat()],
  },
};
