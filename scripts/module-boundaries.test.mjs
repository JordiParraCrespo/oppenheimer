/**
 * The import rules for modules in the unit layout, run by dependency-cruiser
 * over two small apps built for the purpose: one that keeps every rule and one
 * that breaks each of them once. The console's own tree only shows that nothing
 * breaks them today.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const cruiser = fileURLToPath(new URL('../node_modules/.bin/depcruise', import.meta.url));
const rules = fileURLToPath(
  new URL('../packages/tsconfig/depcruise/frontend-app.cjs', import.meta.url),
);

const roots = [];
after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

const PACKAGES = ['react', '@tanstack/react-query', '@tanstack/react-router'];

/** `from -> to` pairs the rules report, by rule, for an app of `files` (each path to what it imports). */
function violations(files, units = {}) {
  const root = mkdtempSync(join(tmpdir(), 'oppenheimer-boundaries-'));
  roots.push(root);
  const write = (path, body) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), body);
  };
  for (const name of PACKAGES) {
    write(`node_modules/${name}/package.json`, JSON.stringify({ name, main: 'index.js' }));
    write(`node_modules/${name}/index.js`, 'module.exports = {};\n');
  }
  write(
    'tsconfig.json',
    JSON.stringify({ compilerOptions: { paths: { '@/*': ['./src/*'] }, jsx: 'react-jsx' } }),
  );
  write(
    'cruiser.cjs',
    `module.exports = require(${JSON.stringify(rules)})(${JSON.stringify({
      product: 'consumer',
      platform: 'web',
      routes: 'src/routes',
      features: 'src/features',
      src: 'src',
      units,
    })});\n`,
  );
  for (const [path, imports] of Object.entries(files)) {
    const lines = imports.map((from, index) =>
      from.startsWith('type ')
        ? `import type { T${index} } from '${from.slice(5)}';\nexport type U${index} = T${index};`
        : `import * as i${index} from '${from}';\nexport const v${index} = i${index};`,
    );
    write(`src/${path}`, `${lines.join('\n')}\nexport const here = 1;\n`);
  }
  const run = spawnSync(cruiser, ['src', '--config', 'cruiser.cjs', '--output-type', 'json'], {
    cwd: root,
    encoding: 'utf8',
  });
  assert.ok(run.stdout, run.stderr);
  const { summary } = JSON.parse(run.stdout);
  return summary.violations.map(
    ({ rule, from, to }) =>
      `${rule.name}: ${from.replace('src/', '')} -> ${to.replace(/^src\//, '').replace(/^node_modules\/(.+)\/index\.js$/, '$1')}`,
  );
}

const TREE = {
  'things/components/thing-glyph.tsx': ['react'],
  'things/hooks/use-thing-actions.ts': ['react'],
  'things/lib/thing-text.ts': ['type react'],
  'things/tables/filter-bar.tsx': ['../components/thing-glyph'],
  'things/tables/things-table/things-table-skeleton.tsx': [],
  'things/tables/things-table/lib/things-search.ts': ['../../../lib/thing-text'],
  'things/tables/things-table/things-facets.tsx': ['@tanstack/react-router', '../filter-bar'],
  'things/tables/things-table/thing-row.tsx': ['../../components/thing-glyph'],
  'things/tables/things-table/hooks/use-things-filters.ts': ['react', '@tanstack/react-router'],
  'things/tables/things-table/things-table.tsx': [
    './thing-row',
    './things-facets',
    './hooks/use-things-filters',
    '@tanstack/react-router',
  ],
  'things/dialogs/thing-dialog/thing-dialog.tsx': ['./steps/steps'],
  'things/dialogs/thing-dialog/steps/steps.tsx': ['./step'],
  'things/dialogs/thing-dialog/steps/step.tsx': [],
  'things/screens/things.tsx': [
    '../tables/things-table/things-table',
    '../tables/things-table/things-table-skeleton',
    '../tables/things-table/lib/things-search',
  ],
  'things/__tests__/thing-row.spec.tsx': [
    '../tables/things-table/thing-row',
    '@tanstack/react-query',
  ],
  'users/screens/users.tsx': [],
  'features/hosts/screens/hosts.tsx': [],
  'routes/things.tsx': [
    '@/things/screens/things',
    '@/things/tables/things-table/lib/things-search',
  ],
  'providers/dialogs.tsx': ['@/things/dialogs/thing-dialog/thing-dialog'],
};
const UNITS = {
  'things/tables/things-table': { exposes: ['lib/things-search'], reads: ['things-facets'] },
};

test('a module that keeps to its units passes', () => {
  assert.deepEqual(violations(TREE, UNITS), []);
});

test('a file or a read a unit does not declare is reported', () => {
  assert.deepEqual(violations(TREE).sort(), [
    'private-to-things-table: routes/things.tsx -> things/tables/things-table/lib/things-search.ts',
    'private-to-things-table: things/screens/things.tsx -> things/tables/things-table/lib/things-search.ts',
    'reads-in-things-table: things/tables/things-table/things-facets.tsx -> @tanstack/react-router',
  ]);
});

test('each boundary reports the import that crosses it', () => {
  const crossed = {
    ...TREE,
    'things/screens/reaches-in.tsx': ['../tables/things-table/thing-row'],
    'things/screens/reaches-nested.tsx': ['../dialogs/thing-dialog/steps/steps'],
    'things/screens/other-module.tsx': ['../../users/screens/users'],
    'things/screens/feature.tsx': ['@/features/hosts/screens/hosts'],
    'things/screens/queries.tsx': ['@tanstack/react-query'],
    'things/components/links.tsx': ['@tanstack/react-router'],
    'things/tables/bar-that-reads.tsx': ['@tanstack/react-router'],
    'things/dialogs/thing-dialog/steps/step.tsx': ['@tanstack/react-router'],
    'things/lib/renders.ts': ['react'],
    'things/tables/things-table/lib/renders.ts': ['react'],
    'features/hosts/screens/uses-module.tsx': ['@/things/screens/things'],
    'routes/hook.tsx': ['@/things/hooks/use-thing-actions'],
    'routes/glyph.tsx': ['@/things/components/thing-glyph'],
    'things/tables/things-table/lib/reads.ts': ['@tanstack/react-router'],
    'things/screens/reaches-hook.tsx': ['../tables/things-table/hooks/use-things-filters'],
    'routes/unit-hook.tsx': ['@/things/tables/things-table/hooks/use-things-filters'],
    'things/lib/draws.tsx': ['react'],
    'things/forms/thing-form.tsx': [],
    'routes/form.tsx': ['@/things/forms/thing-form'],
    'routes/bar.tsx': ['@/things/tables/filter-bar'],
    'providers/screen.tsx': ['@/things/screens/things'],
  };
  assert.deepEqual(violations(crossed, UNITS).sort(), [
    'features-do-not-import-modules: features/hosts/screens/uses-module.tsx -> things/screens/things.tsx',
    'module-components-stay-pure: things/components/links.tsx -> @tanstack/react-router',
    'module-components-stay-pure: things/tables/bar-that-reads.tsx -> @tanstack/react-router',
    'module-lib-has-no-jsx: things/lib/draws.tsx -> react',
    'module-lib-has-no-jsx: things/lib/renders.ts -> react',
    'module-lib-has-no-jsx: things/tables/things-table/lib/renders.ts -> react',
    'modules-are-islands: things/screens/feature.tsx -> features/hosts/screens/hosts.tsx',
    'modules-are-islands: things/screens/other-module.tsx -> users/screens/users.tsx',
    'modules-query-through-the-product: things/screens/queries.tsx -> @tanstack/react-query',
    'private-to-thing-dialog: things/screens/reaches-nested.tsx -> things/dialogs/thing-dialog/steps/steps.tsx',
    'private-to-things-table: routes/unit-hook.tsx -> things/tables/things-table/hooks/use-things-filters.ts',
    'private-to-things-table: things/screens/reaches-hook.tsx -> things/tables/things-table/hooks/use-things-filters.ts',
    'private-to-things-table: things/screens/reaches-in.tsx -> things/tables/things-table/thing-row.tsx',
    'providers-mount-module-dialogs: providers/screen.tsx -> things/screens/things.tsx',
    'reads-in-steps: things/dialogs/thing-dialog/steps/step.tsx -> @tanstack/react-router',
    'reads-in-things-table: things/tables/things-table/lib/reads.ts -> @tanstack/react-router',
    'routes-mount-units: routes/bar.tsx -> things/tables/filter-bar.tsx',
    'routes-mount-units: routes/form.tsx -> things/forms/thing-form.tsx',
    'routes-mount-units: routes/glyph.tsx -> things/components/thing-glyph.tsx',
    'routes-mount-units: routes/hook.tsx -> things/hooks/use-thing-actions.ts',
    'routes-mount-units: routes/unit-hook.tsx -> things/tables/things-table/hooks/use-things-filters.ts',
  ]);
});
