/**
 * Which API module may import from which is written down in
 * `apps/api/module-graph.json`. A module that starts importing from one it is
 * not listed against fails, so a new coupling between features is a reviewed
 * edit to that file rather than a line nobody notices; a listed edge nothing
 * uses any more fails too, so the graph only ever shrinks silently.
 *
 * The edges are dependency-cruiser's, read with the same parser and tsconfig
 * as `pnpm --filter @oppenheimer/api arch`, so the two checks never disagree
 * on what imports what. Run with `pnpm check:api-structure`.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cruise } from 'dependency-cruiser';
import extractTSConfig from 'dependency-cruiser/config-utl/extract-ts-config';

const root = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');

/**
 * Every module may import from the authentication and authorization kernel
 * without saying so; what the kernel itself may import is `auth-is-a-kernel`
 * in `.dependency-cruiser.cjs`.
 */
const KERNELS = new Set(['auth', 'authz']);

/** Directories under `src` that are not feature modules. */
const NON_MODULES = new Set(['config', 'database', '__tests__']);

/** Tests are held to the structure contract, not to the dependency direction. */
const TESTS = '\\.spec\\.ts$|/__tests__/';

const moduleOf = (path) => /^src\/([^/]+)\//.exec(path)?.[1];

/** The modules each module's production code imports from, kernels left out. */
async function moduleImports(apiDir, modules) {
  const known = new Set(modules);
  const tsConfigFile = join(apiDir, 'tsconfig.json');
  const cwd = process.cwd();
  process.chdir(apiDir);
  try {
    const { output } = await cruise(
      ['src'],
      {
        tsPreCompilationDeps: true,
        doNotFollow: { path: 'node_modules' },
        exclude: { path: TESTS },
        ...(existsSync(tsConfigFile) ? { tsConfig: { fileName: tsConfigFile } } : {}),
      },
      undefined,
      existsSync(tsConfigFile) ? { tsConfig: extractTSConfig(tsConfigFile) } : {},
    );
    const graph = new Map(modules.map((name) => [name, new Map()]));
    for (const { source, dependencies } of output.modules) {
      const from = moduleOf(source);
      if (!known.has(from)) continue;
      for (const { resolved } of dependencies) {
        const to = moduleOf(resolved);
        if (to === from || !known.has(to) || KERNELS.has(to)) continue;
        if (!graph.get(from).has(to)) graph.get(from).set(to, source);
      }
    }
    return graph;
  } finally {
    process.chdir(cwd);
  }
}

/**
 * Check `apiDir`'s `src` against its `module-graph.json`. Returns the
 * failures, each `{ kind, message }`.
 */
export async function checkModuleGraph(apiDir) {
  const errors = [];
  const fail = (kind, message) => errors.push({ kind, message });
  const modules = readdirSync(join(apiDir, 'src'), { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !NON_MODULES.has(entry.name))
    .map((entry) => entry.name);
  const listed = JSON.parse(readFileSync(join(apiDir, 'module-graph.json'), 'utf8')).modules ?? {};
  for (const [from, targets] of Object.entries(listed)) {
    if (Array.isArray(targets)) continue;
    fail(
      'module-graph-malformed',
      `module-graph.json lists ${from} with ${JSON.stringify(targets)}: list module names in an array`,
    );
    listed[from] = [];
  }
  const actual = await moduleImports(apiDir, modules);
  for (const [from, targets] of actual) {
    for (const [to, file] of targets) {
      if (listed[from]?.includes(to)) continue;
      fail(
        'module-dependency-unlisted',
        `src/${from} imports from ${to} (${file}), which module-graph.json does not list: add "${to}" under "${from}" in apps/api/module-graph.json if the coupling is meant, or import through a port instead`,
      );
    }
  }
  for (const [from, targets] of Object.entries(listed)) {
    for (const to of targets) {
      if (actual.get(from)?.has(to)) continue;
      fail(
        'module-dependency-unused',
        `module-graph.json lists ${from} → ${to}, but nothing in src/${from} imports from ${to} any more: delete it`,
      );
    }
  }
  return errors;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const errors = await checkModuleGraph(join(root, 'apps/api'));
  if (errors.length > 0) {
    for (const { kind, message } of errors) console.error(`✗ [${kind}] ${message}`);
    process.exit(1);
  }
  const edges = Object.values(
    JSON.parse(readFileSync(join(root, 'apps/api/module-graph.json'), 'utf8')).modules,
  );
  console.log(
    `API module graph: ${edges.flat().length} listed dependencies, all in use, none unlisted.`,
  );
}
