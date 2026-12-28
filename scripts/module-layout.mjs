/**
 * The module layout under an app's `src/`, checked: what a module may hold,
 * where a folder unit's entry is, and that the app's `units.cjs` names only
 * what exists. The layout itself is `packages/tsconfig/depcruise/frontend-modules.cjs`,
 * which the import rules read too. Used by `check-frontend-structure.mjs`.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative } from 'node:path';

const require = createRequire(import.meta.url);
const {
  FAMILIES,
  SHARED,
  UNIT_DIRS,
  modulesIn,
  nameOf,
  unitsIn,
} = require('../packages/tsconfig/depcruise/frontend-modules.cjs');

const LAYOUT = `${FAMILIES.join(', ')}, ${SHARED.join(', ')}, or a folder entered through the file with its name`;
const dirsIn = (dir) =>
  existsSync(dir)
    ? readdirSync(dir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name)
    : [];
const fileFor = (dir, name) =>
  ['tsx', 'ts'].map((extension) => join(dir, `${name}.${extension}`)).find(existsSync);

/** The modules of an app: their directories, and what the app declares for their units. */
export function modulesOfApp(appDir) {
  const src = join(appDir, 'src');
  const manifest = join(appDir, 'units.cjs');
  return {
    src,
    names: modulesIn(src),
    declared: existsSync(manifest) ? require(manifest) : {},
  };
}

/**
 * What is wrong with a file's name or with where it is, by its path in the
 * module. A hook is always in a `hooks/` and a plain helper always in a `lib/`,
 * the unit's own or the module's, even when it is the only one: one rule leaves
 * nothing to weigh.
 */
function placeProblem(path) {
  if (!/\.tsx?$/.test(path)) return null;
  const [file, dir] = path.split('/').reverse();
  if (/[A-Z_]/.test(file)) return 'a file name is kebab-case (thing-row.tsx, not ThingRow.tsx)';
  if (path.startsWith('__tests__/')) return null;
  if (/\.(?:spec|test)\.tsx?$/.test(file)) {
    return "a module's specs are in its __tests__/ (apps/web/src/sessions/__tests__/agent-note.spec.ts)";
  }
  if (file.startsWith('use-') !== (dir === 'hooks')) {
    return dir === 'hooks'
      ? 'hooks/ holds use-* files only'
      : 'a use-* file goes in the hooks/ of the part that uses it, or of the module when several do';
  }
  if (dir !== 'hooks' && file.endsWith('.ts') !== (dir === 'lib')) {
    return dir === 'lib'
      ? 'lib/ holds plain .ts files; a component goes beside the entry'
      : 'a plain .ts file goes in the lib/ of the part that uses it, or of the module when several do';
  }
  return null;
}

/** A dialog's frame: `Dialog`, `ConfirmDialog` and the like, imported from the design system or the kit. */
const DIALOG_FRAME =
  /import\s*{([^}]*)}\s*from\s*'@oppenheimer\/(?:design-system-web|frontend-web)(?:\/[^']*)?'/g;

/** The dialog frame a file outside `dialogs/` draws, if it draws one. */
function strayDialog(path, source) {
  if (/^(?:dialogs|__tests__)\//.test(path)) return null;
  for (const [, names] of source.matchAll(DIALOG_FRAME)) {
    const frame = names
      .split(',')
      .map((name) => name.trim().split(/\s+as\s+/)[0])
      .find((name) => /^(?:[A-Z]\w*)?Dialog$/.test(name));
    if (frame) return frame;
  }
  return null;
}

/** What is wrong with the layout of an app's modules. `allowed` holds the names a module may take. */
export function moduleLayoutProblems(appDir, { app, allowed }) {
  const { src, names, declared } = modulesOfApp(appDir);
  const problems = [];
  const known = new Set();

  for (const name of names) {
    const moduleDir = join(src, name);
    const label = `${app}/src/${name}`;
    if (!allowed.has(name)) {
      problems.push(
        `${label}: a directory of src/ beside the app's own is a module, named after one of the kernel or the product package`,
      );
      continue;
    }
    for (const entry of readdirSync(moduleDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) {
        problems.push(`${label}/${entry.name}: a module holds no loose file (${LAYOUT})`);
      } else if (SHARED.includes(entry.name) && entry.name !== '__tests__') {
        for (const inner of readdirSync(join(moduleDir, entry.name), { withFileTypes: true })) {
          if (inner.isDirectory()) {
            problems.push(
              `${label}/${entry.name}/${inner.name}: ${entry.name}/ holds files several units use; a piece with private files is a unit of its own`,
            );
          }
        }
      }
    }
    for (const unit of unitsIn(moduleDir)) {
      known.add(`${name}/${unit}`);
      for (const dir of UNIT_DIRS) {
        for (const inner of dirsIn(join(moduleDir, unit, dir))) {
          problems.push(`${label}/${unit}/${dir}/${inner}: ${dir}/ holds files, never a folder`);
        }
      }
      if (!fileFor(join(moduleDir, unit), nameOf(unit))) {
        problems.push(
          `${label}/${unit}: no ${nameOf(unit)}.tsx — a folder is entered through the file with its name; a module holds ${LAYOUT}`,
        );
      }
    }
    for (const entry of readdirSync(moduleDir, { recursive: true })) {
      if (/(^|\/)index\.tsx?$/.test(entry)) {
        problems.push(`${label}/${entry}: no barrels inside a module; import the file by its path`);
      } else {
        const place = placeProblem(entry);
        if (place) problems.push(`${label}/${entry}: ${place}`);
        const frame = entry.endsWith('.tsx')
          ? strayDialog(entry, readFileSync(join(moduleDir, entry), 'utf8'))
          : null;
        if (frame) {
          problems.push(
            `${label}/${entry}: draws a ${frame} — a dialog is a unit of ${label}/dialogs/, with its own mutation; whoever opens it renders it by name`,
          );
        }
      }
    }
  }

  for (const [unit, { exposes = [], reads = [] }] of Object.entries(declared)) {
    if (!known.has(unit)) {
      problems.push(`${app}/units.cjs: '${unit}' is not a folder unit of a module`);
      continue;
    }
    for (const file of [...exposes, ...reads]) {
      if (!fileFor(join(src, unit), file)) {
        problems.push(`${app}/units.cjs: '${unit}' declares ${file}, which it does not hold`);
      }
    }
  }
  return problems;
}

/** What several units share and hand what it shows, by its path under `src/`: it takes props and never reads. */
const TAKES_PROPS = /^[^/]+\/(?:components\/|forms\/|tables\/[^/]+$)/;

/** Whether a module's component may read data itself, by its file: the same line the import rules draw. */
function mayRead(path, declared) {
  const parts = path.replace(/\.tsx?$/, '').split('/');
  const file = parts.pop();
  const [, group] = parts;
  if (TAKES_PROPS.test(path)) return false;
  if (parts.length === 2 && FAMILIES.includes(group)) return true;
  return file === parts.at(-1) || (declared[parts.join('/')]?.reads ?? []).includes(file);
}

/**
 * Every component file of the app's modules, with whether it only takes props,
 * and the components it imports from its own module and whether each may read
 * for itself.
 */
export function* moduleComponents(appDir) {
  const { src, names, declared } = modulesOfApp(appDir);
  for (const name of names) {
    for (const entry of readdirSync(join(src, name), { recursive: true })) {
      if (!entry.endsWith('.tsx') || entry.includes('__tests__/')) continue;
      const file = join(src, name, entry);
      const source = readFileSync(file, 'utf8');
      const locals = new Map();
      for (const [, imported, from] of source.matchAll(
        /import\s*{([^}]*)}\s*from\s*'((?:\.|@\/)[^']*)'/g,
      )) {
        const target = from.startsWith('@/') ? join(src, from.slice(2)) : join(dirname(file), from);
        const path = relative(src, target);
        if (!path.startsWith(`${name}/`)) continue;
        for (const part of imported.split(',')) {
          const local = part
            .trim()
            .split(/\s+as\s+/)
            .pop();
          if (/^[A-Z]/.test(local)) locals.set(local, { path, reads: mayRead(path, declared) });
        }
      }
      yield { file, source, locals, takesProps: TAKES_PROPS.test(`${name}/${entry}`) };
    }
  }
}
