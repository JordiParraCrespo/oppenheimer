import { existsSync, globSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';
import { moduleCache } from './vitest.module-cache';

const include = ['src/**/*.integration.spec.ts'];

/**
 * What a file cannot share a module graph with. The auth config reads `DB_*` and
 * `REDIS_*` once, when it is imported, and the app imports it: a second file in
 * the same graph would sign in against the first one's database. A module mock
 * changes what every later file imports.
 */
const NEEDS_ITS_OWN_GRAPH =
  /\/(?:app\.module|better-auth\.config)'|\bvi\s*\.\s*(?:mock|doMock|unmock|doUnmock)\s*\(/;

/** The helpers beside the specs that a file imports, by path. */
function helpersOf(file: string, source: string): string[] {
  return [...source.matchAll(/from '(\.[^']+)'/g)]
    .map(([, path = '']) => `${join(dirname(file), path)}.ts`)
    .filter((path) => path.includes('__tests__') && existsSync(path));
}

/** Whether a spec, or a helper that it imports, needs a module graph of its own. */
function needsItsOwnGraph(file: string): boolean {
  const source = readFileSync(file, 'utf8');
  return NEEDS_ITS_OWN_GRAPH.test(source) || helpersOf(file, source).some(needsItsOwnGraph);
}

const isolated = globSync(include).filter(needsItsOwnGraph);

export default defineConfig({
  // The SWC plugin emits the decorator metadata NestJS relies on for
  // constructor-based dependency injection. Without it, type-only injected
  // params (e.g. ConfigService) resolve to `undefined`.
  plugins: [swc.vite()],
  test: {
    globals: true,
    root: './',
    ...moduleCache('integration'),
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
