import { join } from 'node:path';
import {
  FAMILIES,
  TAKES_PROPS,
} from '../../../../packages/tsconfig/depcruise/frontend-modules.cjs';
import { FEATURE_KINDS } from './apps.mjs';

/** The kinds of the phone app that are handed what they show, and those that may read it. */
const PURE_KINDS = ['forms', 'components'];
const FETCHING_KINDS = ['screens', 'sections', 'dialogs'];

/** What a file calls each of `names`, the inside of an import's braces. */
export const importedAs = (names) =>
  names
    .split(',')
    .map((part) =>
      part
        .trim()
        .split(/\s+as\s+/)
        .pop(),
    )
    .filter(Boolean);

const componentsIn = (names) => importedAs(names).filter((name) => /^[A-Z]/.test(name));

/** Whether a file of the console takes props and never reads, by its path under `src/`. */
const takesProps = (path) => new RegExp(`^[^/]+/(?:${TAKES_PROPS})`).test(path);

/** Whether a module's component may read data itself, by its file: the same line the import rules draw. */
function mayRead(path, declared) {
  const parts = path.replace(/\.tsx?$/, '').split('/');
  const file = parts.pop();
  const [, group] = parts;
  if (takesProps(path)) return false;
  if (parts.length === 2 && FAMILIES.includes(group)) return true;
  return file === parts.at(-1) || (declared[parts.join('/')]?.reads ?? []).includes(file);
}

/** The components that a file of a module imports from its own module. */
function importedInModule(file, module, src, declared) {
  const byName = new Map();
  for (const [, names, from] of file.text.matchAll(
    /import\s*{([^}]*)}\s*from\s*'((?:\.|@\/)[^']*)'/g,
  )) {
    const target = from.startsWith('@/') ? join(src, from.slice(2)) : join(file.path, '..', from);
    if (!target.startsWith(`${module}/`)) continue;
    const path = target.slice(src.length + 1);
    for (const name of componentsIn(names))
      byName.set(name, { path, reads: mayRead(path, declared) });
  }
  return byName;
}

/**
 * The components that a file of a feature imports from elsewhere in its own
 * feature. The kind directory decides whether handing one a query result is a
 * mistake: `forms/` and `components/` are forbidden to fetch, so the section
 * above them *must* pass the pending flag and the error down. A `sections/`,
 * `dialogs/` or `screens/` sibling has no such excuse. One from the same
 * directory, `./x`, goes by.
 */
function importedInFeature(file) {
  const byName = new Map();
  for (const [, names, kind] of file.text.matchAll(
    /import\s*(?:type\s*)?{([^}]*)}\s*from\s*'(?:[^']*features\/[^'/]+|\.\.)\/([a-z_]+)\/[^']*'/g,
  )) {
    const origin = { path: `${kind}/`, reads: FETCHING_KINDS.includes(kind) };
    for (const name of componentsIn(names)) byName.set(name, origin);
  }
  return byName;
}

/**
 * The components of an app's modules or features: each `file`, whether it only
 * `takesProps`, what `@/` stands for there (`alias`), and `locals`, the
 * components it takes from its own module by name, each with the `path` it is at
 * and whether it `reads` for itself.
 */
export function componentsOf(tree, app) {
  if (app.features) {
    const root = join(app.app, app.features);
    // `<feature>/<kind>/<file>`: what a folder of `__tests__/` holds is only for the specs.
    const files = tree
      .filesUnder(root)
      .filter(({ path }) => {
        const [, kind, ...inside] = path.slice(root.length + 1).split('/');
        return FEATURE_KINDS.includes(kind) && inside.length === 1;
      })
      .filter(({ isTypeScript, isSpec }) => isTypeScript && !isSpec);
    return files.map((file) => ({
      file,
      alias: app.app,
      takesProps: PURE_KINDS.includes(file.path.split('/').at(-2)),
      locals: importedInFeature(file),
    }));
  }
  const src = join(app.app, app.src);
  const declared = tree.declaredUnitsOf(app);
  return tree.modulesOf(app).flatMap((module) =>
    tree
      .sources(module)
      .filter(({ name }) => name.endsWith('.tsx'))
      .map((file) => ({
        file,
        alias: src,
        takesProps: takesProps(file.path.slice(src.length + 1)),
        locals: importedInModule(file, module, src, declared),
      })),
  );
}
