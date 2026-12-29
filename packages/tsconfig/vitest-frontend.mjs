import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MODULE_MOCK } from './vitest-module-mock.mjs';

/**
 * The three vitest projects of the packages with component specs (`apps/web`,
 * `packages/frontend/web`), in one place.
 *
 * The first two want opposite things from the React Compiler, and that is the
 * whole point of their being apart:
 *
 * - `unit` runs it, so a test exercises what production ships.
 * - `render-budget` does not. The compiler memoises a badly-shaped component
 *   into a clean profile — a page threading a query down to a single consumer,
 *   a picker redrawing thirty-three toggles for one click, both read as zero
 *   wasted renders with it on — so a `*-render.spec.tsx` that ran with it
 *   enabled would be measuring the build step rather than the code.
 *
 * - `logic` is the `*.spec.ts` that only call functions: no DOM, no module mock
 *   ({@link isLogic}). Most of their time went to importing the design system and
 *   the domain package again for each file, so they share one module graph per
 *   worker, in Node. `vitest-shared-world.mjs` fails one that leaves something
 *   behind, and one that does need a DOM fails on the missing global: it says
 *   `@vitest-environment jsdom` at its top and runs in `unit`.
 *
 * `unit` and `render-budget` run on the `vmThreads` pool. A spec's time is mostly building a jsdom
 * and importing React and the design system, not its tests; the default pool
 * pays that per file, a VM context per file on a long-lived worker pays the
 * jsdom once per worker and still gives each file its own modules, document,
 * storage and globals, so `vi.mock` and a leftover tree stay inside the file.
 * Those contexts pile up in the worker until it is recycled, by default at the
 * machine's memory over its CPU count: `apps/web` reached 8.7GB, and on the CI
 * VM other packages' tests stalled for 20 to 70 seconds beside it (main-red
 * #1066). {@link VM_MEMORY_LIMIT} recycles a worker sooner.
 * Inside a VM context jsdom behaves more like a browser than it does under
 * `forks`: `window.location` cannot be redefined, and Node's globals that jsdom
 * does not implement (`ReadableStream`) are absent.
 *
 * It is shared rather than copied into each package because the failure mode is
 * silent: a package that sets up only the `unit` project still runs its budget
 * specs, with the compiler on, and they pass.
 */

/** Specs whose subject is what a component *costs*, not what it shows. */
const RENDER_BUDGET = 'src/**/*-render.spec.tsx';
const LOGIC_SPECS = 'src/**/*.spec.ts';
const ALL_SPECS = [LOGIC_SPECS, 'src/**/*.spec.tsx'];
/** What a spec that needs a browser names in its source. */
const NEEDS_DOM =
  /@vitest-environment\s+jsdom|@testing-library\/|\b(?:document|window|navigator|localStorage|sessionStorage|HTMLElement|DOMParser)\b/;
const LOGIC_GUARD = fileURLToPath(new URL('./vitest-logic-guard.mjs', import.meta.url));
/** Per worker: `apps/web` peaks at 5.1GB with it, 8.7GB without, and runs no slower. */
const VM_MEMORY_LIMIT = '1GB';

/** Whether a spec can share its module graph with others, and do without a DOM. */
function isLogic(source) {
  return !MODULE_MOCK.test(source) && !NEEDS_DOM.test(source);
}

/**
 * The specs of the `logic` project, by path from `root`.
 *
 * The scan reads specs only, so it refuses a module mock written in a helper:
 * the spec that imports it would leak the mock into its neighbours.
 */
function logicSpecs(root) {
  const read = (file) => readFileSync(join(root, file), 'utf8');
  const hidden = globSync('src/**/*.{ts,tsx}', { cwd: root, exclude: ALL_SPECS }).filter((file) =>
    MODULE_MOCK.test(read(file)),
  );
  if (hidden.length > 0) {
    throw new Error(
      `vi.mock outside a spec is invisible to the isolation scan: ${hidden.join(', ')}. ` +
        'Call it in each spec that needs the mock.',
    );
  }
  return globSync(LOGIC_SPECS, { cwd: root }).filter((file) => isLogic(read(file)));
}

/**
 * @param {object} options
 * @param {string} options.root the package's own directory (`import.meta.dirname`)
 * @param {(config?: unknown) => unknown} options.react the package's `@vitejs/plugin-react`
 * @param {Record<string, string>} [options.alias] `resolve.alias`, for an app's `@/`
 * @returns {{ vmMemoryLimit: string, projects: unknown[] }} the `test` block for `defineConfig`
 */
export function frontendVitestProjects({ root, react, alias }) {
  const resolve = alias ? { alias } : undefined;
  const logic = logicSpecs(root);

  return {
    // Read from the root only: set inside a project, vitest ignores it.
    vmMemoryLimit: VM_MEMORY_LIMIT,
    projects: [
      {
        plugins: [react({ compiler: true })],
        resolve,
        test: {
          name: 'unit',
          pool: 'vmThreads',
          environment: 'jsdom',
          include: ALL_SPECS,
          exclude: [RENDER_BUDGET, ...logic],
        },
      },
      {
        plugins: [react()],
        resolve,
        test: {
          name: 'render-budget',
          pool: 'vmThreads',
          environment: 'jsdom',
          include: [RENDER_BUDGET],
        },
      },
      {
        plugins: [react({ compiler: true })],
        resolve,
        test: {
          name: 'logic',
          pool: 'threads',
          environment: 'node',
          isolate: false,
          include: logic,
          setupFiles: [LOGIC_GUARD],
          unstubEnvs: true,
          unstubGlobals: true,
        },
      },
    ],
  };
}
