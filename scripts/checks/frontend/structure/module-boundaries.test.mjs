/**
 * The import rules for modules in the unit layout, run by dependency-cruiser
 * over two small apps built for the purpose: one that keeps every rule and one
 * that breaks each of them. The console's own tree only shows that nothing
 * breaks them today. The rules for an app with `features/` are asked in
 * `packages/tsconfig/depcruise/package-rules.test.mjs`.
 */
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { silentRules } from '../../../../packages/tsconfig/depcruise/silent-rules.mjs';

const cruiser = fileURLToPath(new URL('../../../../node_modules/.bin/depcruise', import.meta.url));
const rules = fileURLToPath(
  new URL('../../../../packages/tsconfig/depcruise/frontend-app.cjs', import.meta.url),
);

const roots = [];
after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

const PACKAGES = [
  '@tanstack/query-core',
  '@tanstack/react-query',
  '@tanstack/react-router',
  'expo-router',
  'react',
  'react-dom',
];
/** The platform kit's entry, and a file behind it. A workspace package that is not here keeps its name. */
const KIT = ['packages/frontend/web/src/index.ts', 'packages/frontend/web/src/shell/nav.tsx'];

/** The folder of an app of `files`, each path under `src/` to what it imports, with its configuration. */
function appOf(files, { units = {}, libThatReads = [] } = {}) {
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
  for (const path of KIT) write(path, 'export const here = 1;\n');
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
      src: 'src',
      units,
      libThatReads,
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
  return root;
}

/** What the rules report in the app at `root`. */
function violationsIn(root) {
  const run = spawnSync(cruiser, ['src', '--config', 'cruiser.cjs', '--output-type', 'json'], {
    cwd: root,
    encoding: 'utf8',
  });
  assert.ok(run.stdout, run.stderr);
  const { summary } = JSON.parse(run.stdout);
  return summary.violations.map(({ rule, from, to }) => ({ rule: rule.name, from, to }));
}

/** The rules of the app at `root`. Some are made from its folders, so they are asked from there. */
const rulesOf = (root) =>
  JSON.parse(
    execFileSync(process.execPath, ['-p', 'JSON.stringify(require("./cruiser.cjs").forbidden)'], {
      cwd: root,
      encoding: 'utf8',
    }),
  );

/** `rule: from -> to` for each, a file by its path under `src/` and an npm package by its name. */
const linesOf = (violations) =>
  violations
    .map(
      ({ rule, from, to }) =>
        `${rule}: ${from.replace('src/', '')} -> ${to.replace(/^src\//, '').replace(/^node_modules\/(.+)\/index\.js$/, '$1')}`,
    )
    .sort();

const TREE = {
  'lib/session.ts': ['react', '@oppenheimer/frontend-consumer/react'],
  'things/components/thing-glyph.tsx': ['react'],
  'things/components/thing-card.tsx': [
    './thing-glyph',
    '../hooks/use-thing-actions',
    '../lib/thing-text',
  ],
  'things/forms/thing-form.tsx': ['../components/thing-card', '../tables/filter-bar'],
  'things/hooks/use-thing-actions.ts': ['react', '@oppenheimer/frontend-consumer/react'],
  'things/lib/thing-text.ts': ['type react', 'type @tanstack/react-router'],
  'things/lib/things-memory.ts': ['@tanstack/react-router'],
  'things/tables/filter-bar.tsx': ['../components/thing-glyph'],
  'things/tables/things-table/things-table-skeleton.tsx': [],
  'things/tables/things-table/lib/things-search.ts': ['../../../lib/thing-text'],
  'things/tables/things-table/things-facets.tsx': ['@tanstack/react-router', '../filter-bar'],
  'things/tables/things-table/thing-row.tsx': [
    '../../components/thing-glyph',
    'type ./things-table',
  ],
  'things/tables/things-table/hooks/use-things-filters.ts': ['react', '@tanstack/react-router'],
  'things/tables/things-table/things-table.tsx': [
    './thing-row',
    './things-facets',
    './hooks/use-things-filters',
    '@tanstack/react-router',
  ],
  'things/dialogs/thing-dialog/thing-dialog.tsx': ['./steps/steps', '../../forms/thing-form'],
  'things/dialogs/thing-dialog/steps/steps.tsx': ['./step'],
  'things/dialogs/thing-dialog/steps/step.tsx': [],
  'things/things-pane/things-pane.tsx': [
    '../dialogs/thing-dialog/thing-dialog',
    '../../../packages/frontend/web/src/index',
  ],
  'things/screens/things.tsx': [
    '../tables/things-table/things-table',
    '../tables/things-table/things-table-skeleton',
    '../tables/things-table/lib/things-search',
    '../things-pane/things-pane',
  ],
  'things/__tests__/thing-row.spec.tsx': [
    '../tables/things-table/thing-row',
    '@tanstack/react-query',
    '@oppenheimer/api-client',
  ],
  'things/__tests__/lib/render-thing.ts': ['react-dom', '@tanstack/react-router'],
  'users/screens/users.tsx': [],
  'routes/things.tsx': [
    '@/things/screens/things',
    '@/things/tables/things-table/lib/things-search',
  ],
  'providers/dialogs.tsx': ['@/things/dialogs/thing-dialog/thing-dialog'],
  '__tests__/things-guard.spec.tsx': ['@/routes/things'],
};
const DECLARED = {
  units: {
    'things/tables/things-table': { exposes: ['lib/things-search'], reads: ['things-facets'] },
  },
  libThatReads: ['^src/things/lib/things-memory\\.ts$'],
};

/** What reads for a file: a package's hooks, React Query and a router. */
const READS = [
  '@oppenheimer/frontend-consumer/react',
  '@tanstack/react-query',
  '@tanstack/react-router',
  'expo-router',
];

/** What a file that imports each of `READS` breaks where `rule` keeps it from reading. */
const refusedReads = (rule, file) => [
  ...READS.map((read) => `${rule}: ${file} -> ${read}`),
  `modules-query-through-the-product: ${file} -> @tanstack/react-query`,
];

const crossed = appOf(
  {
    ...TREE,
    // Another module, a route, a provider.
    'things/screens/other-module.tsx': ['../../users/screens/users'],
    'things/screens/names-a-route.tsx': ['type @/routes/things'],
    'things/__tests__/things-guard.spec.tsx': ['@/routes/things'],
    'things/hooks/use-provider.ts': ['@/providers/dialogs'],
    'lib/reaches-module.ts': ['type @/things/lib/thing-text'],
    'lib/reaches-route.ts': ['@/routes/things'],
    'lib/reaches-provider.ts': ['@/providers/dialogs'],
    'routes/hook.tsx': ['@/things/hooks/use-thing-actions'],
    'routes/glyph.tsx': ['@/things/components/thing-glyph'],
    'routes/form.tsx': ['@/things/forms/thing-form'],
    'routes/bar.tsx': ['@/things/tables/filter-bar'],
    'routes/unit-hook.tsx': ['@/things/tables/things-table/hooks/use-things-filters'],
    'providers/screen.tsx': ['@/things/screens/things'],
    // The files of a unit.
    'things/screens/reaches-in.tsx': ['../tables/things-table/thing-row'],
    'things/screens/reaches-hook.tsx': ['../tables/things-table/hooks/use-things-filters'],
    'things/screens/reaches-nested.tsx': ['../dialogs/thing-dialog/steps/steps'],
    'things/screens/reaches-pane.tsx': ['../things-pane/pane-title'],
    'things/dialogs/thing-dialog/reaches-step.tsx': ['./steps/step'],
    'things/dialogs/thing-dialog/steps/step.tsx': READS,
    'things/dialogs/thing-dialog/thing-title.tsx': READS,
    'things/tables/things-table/thing-cell.tsx': READS,
    'things/things-pane/pane-title.tsx': READS,
    // What takes props.
    'things/components/links.tsx': READS,
    'things/forms/submits.tsx': ['@oppenheimer/frontend-consumer/react'],
    'things/tables/bar-that-reads.tsx': ['@tanstack/react-router'],
    'things/components/opens-dialog.tsx': ['../dialogs/thing-dialog/thing-dialog'],
    'things/components/mounts-pane.tsx': ['../things-pane/things-pane'],
    'things/forms/names-a-screen.tsx': ['type ../screens/things'],
    'things/tables/bar-of-a-table.tsx': ['../tables/things-table/lib/things-search'],
    // A lib/, the module's and a unit's.
    'things/lib/reads.ts': READS,
    'things/tables/things-table/lib/reads.ts': ['@tanstack/react-router'],
    'things/lib/draws.tsx': ['react'],
    'things/lib/renders.ts': ['react-dom'],
    'things/tables/things-table/lib/renders.ts': ['react'],
    // The data layer, the packages, a circle.
    'things/screens/queries.tsx': [
      '@tanstack/react-query',
      'type @tanstack/query-core',
      '@oppenheimer/api-client',
    ],
    'routes/admin.tsx': ['@oppenheimer/frontend-admin'],
    'routes/kit-file.tsx': ['../../packages/frontend/web/src/shell/nav'],
    'things/components/parent.tsx': ['./child'],
    'things/components/child.tsx': ['./parent'],
  },
  DECLARED,
);
const crossings = violationsIn(crossed);

test('a module that keeps to its units passes', () => {
  assert.deepEqual(linesOf(violationsIn(appOf(TREE, DECLARED))), []);
});

test('a file or a read that the app does not declare is reported', () => {
  assert.deepEqual(linesOf(violationsIn(appOf(TREE))), [
    'module-lib-stays-pure: things/lib/things-memory.ts -> @tanstack/react-router',
    'private-to-things-table: routes/things.tsx -> things/tables/things-table/lib/things-search.ts',
    'private-to-things-table: things/screens/things.tsx -> things/tables/things-table/lib/things-search.ts',
    'reads-in-things-table: things/tables/things-table/things-facets.tsx -> @tanstack/react-router',
  ]);
});

test('each boundary reports the import that crosses it', () => {
  assert.deepEqual(
    linesOf(crossings),
    [
      'app-lib-below-modules: lib/reaches-module.ts -> things/lib/thing-text.ts',
      'app-lib-below-modules: lib/reaches-provider.ts -> providers/dialogs.tsx',
      'app-lib-below-modules: lib/reaches-route.ts -> routes/things.tsx',
      'kit-through-its-entry: routes/kit-file.tsx -> packages/frontend/web/src/shell/nav.tsx',
      ...refusedReads('module-components-stay-pure', 'things/components/links.tsx'),
      'module-components-stay-pure: things/components/mounts-pane.tsx -> things/things-pane/things-pane.tsx',
      'module-components-stay-pure: things/components/opens-dialog.tsx -> things/dialogs/thing-dialog/thing-dialog.tsx',
      'module-components-stay-pure: things/forms/names-a-screen.tsx -> things/screens/things.tsx',
      'module-components-stay-pure: things/forms/submits.tsx -> @oppenheimer/frontend-consumer/react',
      'module-components-stay-pure: things/tables/bar-of-a-table.tsx -> things/tables/things-table/lib/things-search.ts',
      'module-components-stay-pure: things/tables/bar-that-reads.tsx -> @tanstack/react-router',
      'module-lib-has-no-jsx: things/lib/draws.tsx -> react',
      'module-lib-has-no-jsx: things/lib/renders.ts -> react-dom',
      'module-lib-has-no-jsx: things/tables/things-table/lib/renders.ts -> react',
      ...refusedReads('module-lib-stays-pure', 'things/lib/reads.ts'),
      'module-lib-stays-pure: things/tables/things-table/lib/reads.ts -> @tanstack/react-router',
      'modules-are-islands: things/screens/other-module.tsx -> users/screens/users.tsx',
      'modules-below-routes: things/__tests__/things-guard.spec.tsx -> routes/things.tsx',
      'modules-below-routes: things/hooks/use-provider.ts -> providers/dialogs.tsx',
      'modules-below-routes: things/screens/names-a-route.tsx -> routes/things.tsx',
      'modules-query-through-the-product: things/screens/queries.tsx -> @oppenheimer/api-client',
      'modules-query-through-the-product: things/screens/queries.tsx -> @tanstack/query-core',
      'modules-query-through-the-product: things/screens/queries.tsx -> @tanstack/react-query',
      'no-circular: things/components/child.tsx -> things/components/parent.tsx',
      'one-product-per-app: routes/admin.tsx -> @oppenheimer/frontend-admin',
      'private-to-steps: things/dialogs/thing-dialog/reaches-step.tsx -> things/dialogs/thing-dialog/steps/step.tsx',
      'private-to-thing-dialog: things/screens/reaches-nested.tsx -> things/dialogs/thing-dialog/steps/steps.tsx',
      'private-to-things-pane: things/screens/reaches-pane.tsx -> things/things-pane/pane-title.tsx',
      'private-to-things-table: routes/unit-hook.tsx -> things/tables/things-table/hooks/use-things-filters.ts',
      'private-to-things-table: things/screens/reaches-hook.tsx -> things/tables/things-table/hooks/use-things-filters.ts',
      'private-to-things-table: things/screens/reaches-in.tsx -> things/tables/things-table/thing-row.tsx',
      'providers-mount-module-dialogs: providers/screen.tsx -> things/screens/things.tsx',
      ...refusedReads('reads-in-steps', 'things/dialogs/thing-dialog/steps/step.tsx'),
      ...refusedReads('reads-in-thing-dialog', 'things/dialogs/thing-dialog/thing-title.tsx'),
      ...refusedReads('reads-in-things-pane', 'things/things-pane/pane-title.tsx'),
      ...refusedReads('reads-in-things-table', 'things/tables/things-table/thing-cell.tsx'),
      'routes-mount-units: routes/bar.tsx -> things/tables/filter-bar.tsx',
      'routes-mount-units: routes/form.tsx -> things/forms/thing-form.tsx',
      'routes-mount-units: routes/glyph.tsx -> things/components/thing-glyph.tsx',
      'routes-mount-units: routes/hook.tsx -> things/hooks/use-thing-actions.ts',
      'routes-mount-units: routes/unit-hook.tsx -> things/tables/things-table/hooks/use-things-filters.ts',
    ].sort(),
  );
});

test('no rule is without a case, and each one fails the check', () => {
  const forbidden = rulesOf(crossed);
  assert.deepEqual(silentRules(forbidden, crossings), []);
  assert.deepEqual(
    forbidden.filter(({ severity }) => severity !== 'error').map(({ name }) => name),
    [],
  );
});
