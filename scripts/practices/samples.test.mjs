/** An agent copies what it is shown, so no skeleton and no document may show what a practice refuses. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { refusedIn } from './support/harness.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));

/** The path each block of code in a document is read at. Only the skeletons name it. */
const SHOWN = {
  // In the heading over it: "## The adapter: `database/bookmark.repository.ts`".
  '.agents/skills/scaffold-module/references/templates.md': ({ heading }) =>
    heading.replace(/^.*`(\S+)`$/, 'apps/api/src/bookmarks/$1'),
  // In its first line: "// apps/web/src/features/things/forms/thing.tsx: what it is".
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
  const refused = (await refusedIn(files)).map(({ practice, path, line, what, fix }) => {
    const { document, line: start } = shown.get(path);
    return `${document}:${start + line - 1} ${what}\n  ${practice}: ${fix}`;
  });
  assert.equal(refused.join('\n'), '');
});
