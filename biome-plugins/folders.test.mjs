/**
 * Where biome.json refuses a manual memo and an effect. The fixtures say what a
 * plugin matches and nothing of where it runs: their own folder is on its list.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const BIOME = join(ROOT, 'node_modules/.bin/biome');
const BOTH_SPELLINGS = `import * as React from 'react';
import { memo, useEffect } from 'react';
export const Row = memo(() => null);
export const Cell = React.memo(() => null);
export const useRow = () => useEffect(() => {});
export const useCell = () => React.useEffect(() => {});
`;

/** What refuses a line in each of these files, linted under this repository's biome.json. */
function refusalsIn(files) {
  const root = mkdtempSync(join(tmpdir(), 'biome-'));
  try {
    for (const path of ['biome.json', 'biome-plugins']) {
      cpSync(join(ROOT, path), join(root, path), { recursive: true });
    }
    for (const file of files) {
      mkdirSync(join(root, dirname(file)), { recursive: true });
      writeFileSync(join(root, file), BOTH_SPELLINGS);
    }
    const args = ['lint', '--vcs-enabled=false', '--reporter=json', 'apps', 'packages'];
    const { stdout } = spawnSync(BIOME, args, { cwd: root, encoding: 'utf8' });
    const { diagnostics } = JSON.parse(stdout);
    return files.map((file) => [
      file,
      ...diagnostics
        .filter(({ location }) => location.path === file)
        .map(({ category }) => category)
        .sort(),
    ]);
  } finally {
    rmSync(root, { recursive: true });
  }
}

test('a manual memo and an effect are refused in both spellings wherever a component is, and in no hooks/', () => {
  const refused = [
    'apps/web/src/hosts/components/host-row.tsx',
    'apps/web/src/hosts/tables/hosts-table/hosts-table.tsx',
    'apps/mobile/app/_layout.tsx',
    'apps/mobile/features/hosts/components/host-row.tsx',
    'apps/mobile/lib/nav.tsx',
    'packages/frontend/web/src/shell/components/rail.tsx',
  ];
  // An effect in one of the console's is refused by `scripts/checks/frontend/structure/react-effects.mjs`.
  const left = [
    'apps/web/src/hosts/hooks/use-host.ts',
    'apps/web/src/hosts/tables/hosts-table/hooks/use-host-filters.ts',
    'apps/mobile/features/hosts/hooks/use-host.ts',
    'packages/frontend/consumer/src/react/hosts.ts',
  ];
  const byImport = 'lint/style/noRestrictedImports';
  assert.deepEqual(refusalsIn([...refused, ...left]), [
    ...refused.map((file) => [file, byImport, byImport, 'plugin', 'plugin']),
    ...left.map((file) => [file]),
  ]);
});
