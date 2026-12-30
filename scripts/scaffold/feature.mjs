#!/usr/bin/env node
/**
 * Scaffold a module of the console: a screen and the panel it composes, in the
 * unit layout (`apps/web/ARCHITECTURE.md`, "A module in the unit layout"). The
 * `/scaffold-feature` skill runs this; what it writes passes
 * `pnpm check:structure` and `pnpm --filter @oppenheimer/web arch` as it lands.
 *
 * The screen and the panel are two files rather than one on purpose. Given a
 * lone screen to fill, the next hand reaches for the query there and threads the
 * result down — which is how a page ends up re-rendering a form because a table
 * refetched. Starting with the query already one level down makes the shape the
 * checks want the shape that is already there. The panel is a unit of its own,
 * a folder inside the screen's, because a unit's entry may read data and a
 * plain file beside the screen may not.
 *
 *   node scripts/scaffold/feature.mjs --app web --module users [--screen users-settings]
 */
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = Object.fromEntries(
  process.argv
    .slice(2)
    .map((arg, i, all) => (arg.startsWith('--') ? [arg.slice(2), all[i + 1]] : []))
    .filter((pair) => pair.length),
);
const APPS = {
  web: {
    dir: 'apps/web',
    product: 'consumer',
    // The same allowlist as `scripts/checks/frontend/structure.mjs`.
    allow: ['public'],
  },
};
const app = APPS[args.app];
if (!app || !args.module) {
  console.error(
    'usage: node scripts/scaffold/feature.mjs --app <web> --module <name> [--screen <name>]',
  );
  process.exit(2);
}
// `fileURLToPath`, not `.pathname`, for a checkout path with a space: see scripts/checks/api/structure.mjs.
const root = fileURLToPath(new URL('../..', import.meta.url)).replace(/\/$/, '');
// Mirrors `modulesOf` in scripts/checks/frontend/structure.mjs.
const modulesOf = (pkg) => {
  const dir = join(root, 'packages/frontend', pkg, 'src/modules');
  return existsSync(dir)
    ? readdirSync(dir).filter((n) => n !== 'core' && statSync(join(dir, n)).isDirectory())
    : [];
};
const allowed = [...modulesOf('core'), ...modulesOf(app.product), ...app.allow];
if (!allowed.includes(args.module)) {
  console.error(
    `"${args.module}" is not a module of @oppenheimer/frontend-core or @oppenheimer/frontend-${app.product}, nor on ${args.app}'s allowlist.\nA module of the console is named after the domain module whose entity it renders. Known: ${allowed.join(', ')}.\nIf the module does not exist yet, add it to the product package first (packages/frontend/${app.product}/src/modules/).`,
  );
  process.exit(1);
}

const moduleDir = join(root, app.dir, 'src', args.module);
if (existsSync(moduleDir)) {
  console.error(
    `${app.dir}/src/${args.module} already exists; add a unit to it instead: a screen in screens/, a table in tables/, a dialog in dialogs/, or a folder at its root (apps/web/ARCHITECTURE.md, "A module in the unit layout").`,
  );
  process.exit(1);
}
const screen = args.screen ?? args.module;
const component = screen.replace(/(^|-)([a-z])/g, (_, __, c) => c.toUpperCase());
const SCREEN = `import { PageHeader, PageHeaderRow } from '@oppenheimer/design-system-web';
import { useTranslation } from 'react-i18next';
import { ${component}Panel } from './${screen}-panel/${screen}-panel';

/** The ${screen} screen. Mount it from a route: \`component: ${component}Screen\`. It composes; the panel fetches. */
export function ${component}Screen() {
  const { t } = useTranslation();

  return (
    <>
      <PageHeader>
        <PageHeaderRow size="display" title={t('common.appName')} />
      </PageHeader>
      <${component}Panel />
    </>
  );
}
`;
const PANEL = `import { useTranslation } from 'react-i18next';

/**
 * The ${screen} panel.
 *
 * A query belongs to whatever draws its result, and that is not automatically
 * this file. Call it here when this panel renders the result; when one child
 * does — a row, a dialog that needs a list only while it is open — the query
 * goes in that child, not here with the value threaded down.
 * \`pnpm check:structure\` catches the single-consumer case; the rest is
 * judgement. See .agents/rules/frontend-architecture.md.
 */
export function ${component}Panel() {
  const { t } = useTranslation();

  return <p>{t('common.appName')}</p>;
}
`;
const screenDir = join(moduleDir, 'screens', screen);
const panelDir = join(screenDir, `${screen}-panel`);
mkdirSync(panelDir, { recursive: true });
writeFileSync(join(screenDir, `${screen}.tsx`), SCREEN);
writeFileSync(join(panelDir, `${screen}-panel.tsx`), PANEL);
console.log(
  `Scaffolded ${app.dir}/src/${args.module}/ with screens/${screen}/${screen}.tsx and the panel it composes, ${screen}-panel/${screen}-panel.tsx.

Next:
  1. Mount the screen from a route (${app.dir}/src/routes/…). A route file composes; it stays under 120 lines.
  2. Put each query in whatever draws its result — the panel, or the row or dialog inside it. Never in the screen above.
  3. Add a folder only with its first file: a table → tables/<name>/, a dialog → dialogs/, a unit's own hook → its hooks/, its plain helpers → its lib/. A private component that reads data, other than a unit's entry, is declared under \`reads\` in ${app.dir}/units.cjs.
  4. pnpm --filter @oppenheimer/${args.app} arch && pnpm check:structure
`,
);
