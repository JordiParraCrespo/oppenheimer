import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The calls that replace a module for every later file in the same graph, so the
 * file that makes one cannot share its graph.
 *
 * Whitespace and line breaks may sit anywhere in the call (`vi\n  .mock(`).
 * `vi.hoisted` replaces nothing on its own; it only feeds a `vi.mock` factory.
 */
export const MODULE_MOCK = /\bvi\s*\.\s*(?:mock|doMock|unmock|doUnmock)\s*\(/;

/**
 * Sorts specs, by path from `root`, into those that replace a module and those
 * that do not, from their source: a new spec lands on its side by itself.
 *
 * The scan reads specs only, so it refuses to run with a module mock written in
 * a helper: the spec that imports it would leak the mock into its neighbours.
 *
 * @param {object} options
 * @param {string} options.root
 * @param {string[]} options.include
 * @param {string[]} [options.exclude]
 */
export function splitByModuleMock({ root, include, exclude = [] }) {
  const mocks = (file) => MODULE_MOCK.test(readFileSync(join(root, file), 'utf8'));
  const hidden = globSync('src/**/*.{ts,tsx}', {
    cwd: root,
    exclude: ['src/**/*.spec.{ts,tsx}'],
  }).filter(mocks);
  if (hidden.length > 0) {
    throw new Error(
      `vi.mock outside a spec is invisible to the isolation scan: ${hidden.join(', ')}. ` +
        'Call it in each spec that needs the mock.',
    );
  }
  const specs = globSync(include, { cwd: root, exclude });
  return { mocking: specs.filter(mocks), plain: specs.filter((file) => !mocks(file)) };
}
