import { existsSync, globSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { MODULE_MOCK } from '@oppenheimer/tsconfig/vitest-module-mock.mjs';
import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

const include = ['src/**/*.integration.spec.ts'];

/**
 * The auth config reads `DB_*` and `REDIS_*` once, when it is imported, so a second
 * file in the same graph would sign in against the first one's database.
 */
const AUTH_CONFIG = join(__dirname, 'src', 'auth', 'infrastructure', 'better-auth.config.ts');

const IMPORT = /(?:\bfrom|\bimport\(|^import)\s*'(\.[^']+)'/gm;

/** The source files that one imports by a relative path. */
function importsOf(file: string): string[] {
  return [...readFileSync(file, 'utf8').matchAll(IMPORT)].flatMap(([, path = '']) => {
    const target = join(dirname(file), path);
    return [`${target}.ts`, join(target, 'index.ts')].filter((each) => existsSync(each));
  });
}

/**
 * Whether a spec needs a module graph of its own: it leads to the auth config, or
 * to a module mock, its own or one in a helper that it imports.
 */
function needsItsOwnGraph(spec: string): boolean {
  const reached = new Set([spec]);
  // The set grows while it is read.
  for (const file of reached) for (const each of importsOf(file)) reached.add(each);
  if (reached.has(AUTH_CONFIG)) return true;
  return [...reached].some((file) => MODULE_MOCK.test(readFileSync(file, 'utf8')));
}

// Knip loads this file too, from the root of the repository.
const isolated = globSync(include, { cwd: __dirname }).filter((spec) =>
  needsItsOwnGraph(join(__dirname, spec)),
);
// A moved auth config would leave every file sharing, and signing in to another's database.
if (!existsSync(AUTH_CONFIG)) throw new Error(`${AUTH_CONFIG} has moved: name its new path here.`);

/** What the plugin below changes of Vite's resolved config, whose types this package cannot load. */
interface ResolvedEnvironments {
  environments: Record<string, { dev: { preTransformRequests: boolean } }>;
}

/**
 * Compiles what a file imports as soon as the file itself is compiled. Vitest turns
 * that off, so a spec that boots the app asked for its thousands of modules one after
 * the other, each on running into its import. A module still runs when it is imported.
 */
const compileImportsAhead = {
  name: 'compile-imports-ahead',
  // On the resolved config, because Vitest writes its own value into the one before it.
  configResolved({ environments }: ResolvedEnvironments) {
    for (const { dev } of Object.values(environments)) dev.preTransformRequests = true;
  },
};

export default defineConfig({
  // The SWC plugin emits the decorator metadata NestJS relies on for
  // constructor-based dependency injection. Without it, type-only injected
  // params (e.g. ConfigService) resolve to `undefined`.
  plugins: [swc.vite(), compileImportsAhead],
  test: {
    globals: true,
    root: './',
    setupFiles: ['./vitest.setup.ts'],
    // One Postgres and one Redis for the run; each file gets a database and a
    // Redis db of its own from `src/__tests__/integration-services.ts`.
    globalSetup: ['./src/__tests__/integration-global-setup.ts'],
    testTimeout: 30000,
    // The app holds Redis/Postgres connections (BullMQ, cache, Better Auth).
    // Tearing the containers down at the end of the suite races with those
    // clients and surfaces benign "Connection is closed" rejections; don't
    // let that teardown noise fail an otherwise-passing boot test.
    dangerouslyIgnoreUnhandledErrors: true,
    projects: [
      {
        extends: true,
        test: {
          name: 'shared',
          include,
          exclude: isolated,
          // One module graph per worker instead of one per file: importing the
          // entities and Nest again for each file was most of the suite's work.
          isolate: false,
          setupFiles: ['./vitest.integration.shared-guard.ts'],
        },
      },
      {
        extends: true,
        test: { name: 'isolated', include: isolated, isolate: true },
      },
    ],
  },
});
