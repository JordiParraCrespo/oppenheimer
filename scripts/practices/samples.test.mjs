/**
 * An agent copies what it is shown, so no skeleton and no document may show what a practice
 * refuses, and no practice may send it to a file that is gone.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadPractices } from '../checks/repo/practices.mjs';
import { checkoutTree } from './support/checkout.mjs';
import { refusedIn } from './support/harness.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));

/** The path each block of code in a document is read at. Only the skeletons name it. */
const SHOWN = {
  // In the heading over it: "## The adapter: `database/bookmark.repository.ts`", or a whole path.
  '.agents/skills/scaffold-module/references/templates.md': ({ heading }) => {
    const path = heading.replace(/^.*`(\S+)`$/, '$1');
    return path.startsWith('packages/') ? path : `apps/api/src/bookmarks/${path}`;
  },
  // In its first line: "// apps/web/src/things/dialogs/rename-thing.tsx: what it is".
  '.agents/skills/scaffold-feature/references/templates.md': ({ code }) =>
    code.match(/^\/\/ ([^\s:]+)/)?.[1],
  'apps/api/ARCHITECTURE.md': ({ line }) =>
    `apps/api/src/shown/commands/show-${line}/show-${line}.command-handler.ts`,
  'apps/docs/docs/architecture/query-keys.md': ({ line }) =>
    `packages/frontend/consumer/src/react/shown-${line}.queries.ts`,
};

/** The blocks of code in a document, each with the line it starts on and the heading over it. */
function blocksIn(document) {
  const text = readFileSync(join(ROOT, document), 'utf8');
  return [...text.matchAll(/^```(?:typescript|tsx?)\n([\s\S]*?)^```$/gm)].map(
    ({ 1: code, index }) => {
      const above = text.slice(0, index);
      const heading = above.match(/^##? .*$/gm).at(-1);
      return { document, code, heading, line: above.split('\n').length + 1 };
    },
  );
}

test('what a skeleton or a document shows breaks no practice', async () => {
  const shown = new Map();
  for (const [document, pathOf] of Object.entries(SHOWN)) {
    for (const block of blocksIn(document)) {
      const path = pathOf(block);
      const isNamed = /^(apps|packages|e2e)\/\S+\.tsx?$/.test(path) && !shown.has(path);
      assert.ok(isNamed, `${document}:${block.line} shows code and names no path for it`);
      shown.set(path, block);
    }
  }
  const files = Object.fromEntries([...shown].map(([path, { code }]) => [path, code]));
  // A line that the skeletons say they leave out.
  files['apps/api/src/app.module.ts'] = 'export const imports = [BookmarksModule];';
  const refused = (await refusedIn(files)).map(({ practice, path, line, what, fix }) => {
    const { document, line: start } = shown.get(path);
    return `${document}:${start + line - 1} ${what}\n  ${practice}: ${fix}`;
  });
  assert.equal(refused.join('\n'), '');
});

/** The files that a text names in backticks. One with a placeholder in it, `<module>` or `*`, goes by. */
const filesNamedIn = (text) =>
  [...text.matchAll(/`([\w./-]+\/[\w.-]+\.\w+)`/g)].map(([, path]) => path);

// Regression: a file moves, and whoever a practice refuses is told to copy one that is gone.
test('each file that a practice tells somebody to look at is there', async () => {
  const files = checkoutTree(ROOT)
    .list('')
    .map((path) => `/${path}`);
  const named = (await loadPractices()).flatMap(({ id, fix }) =>
    filesNamedIn(fix).map((path) => ({ id, path })),
  );
  assert.ok(named.length > 0, 'no practice names a file');
  // A path may start in any folder: at the root, in the API, in the module that the text speaks of.
  const isGone = ({ path }) => !files.some((file) => file.endsWith(`/${path}`));
  assert.deepEqual(named.filter(isGone), []);
});
