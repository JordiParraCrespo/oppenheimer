import {
  FAMILIES,
  nameOf,
  SHARED,
  UNIT_DIRS,
} from '../../../../packages/tsconfig/depcruise/frontend-modules.cjs';
import { Rule } from '../../../lib/rule-check.mjs';

const LAYOUT = `${FAMILIES.join(', ')}, ${SHARED.join(', ')}, or a folder entered through the file with its name`;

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
    return "a module's specs are in its __tests__/ (apps/web/src/sessions/__tests__/cloud-chat-setup.spec.ts)";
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

/**
 * What a module of the console may hold, and where a folder unit's entry is.
 * The layout itself is `packages/tsconfig/depcruise/frontend-modules.cjs`, which
 * the import rules read too.
 */
export class ModuleLayout extends Rule {
  *breaches() {
    for (const app of this.tree.apps) {
      const allowed = this.tree.modulesAllowedIn(app);
      for (const module of this.tree.modulesOf(app)) {
        if (allowed.has(nameOf(module))) {
          yield* this.#folders(module);
          yield* this.#units(module);
          yield* this.#files(module);
        } else {
          yield {
            path: module,
            says: "a directory of src/ beside the app's own is a module, named after one of the kernel or the product package",
          };
        }
      }
    }
  }

  *#folders(module) {
    const { files, folders } = this.tree.entries(module);
    for (const name of files) {
      yield { path: `${module}/${name}`, says: `a module holds no loose file (${LAYOUT})` };
    }
    for (const name of folders) {
      if (!SHARED.includes(name) || name === '__tests__') continue;
      for (const inner of this.tree.entries(`${module}/${name}`).folders) {
        yield {
          path: `${module}/${name}/${inner}`,
          says: `${name}/ holds files several units use; a piece with private files is a unit of its own`,
        };
      }
    }
  }

  *#units(module) {
    for (const unit of this.tree.unitsOf(module)) {
      const path = `${module}/${unit}`;
      for (const dir of UNIT_DIRS) {
        for (const inner of this.tree.entries(`${path}/${dir}`).folders) {
          yield { path: `${path}/${dir}/${inner}`, says: `${dir}/ holds files, never a folder` };
        }
      }
      if (!this.tree.hasModule(`${path}/${nameOf(unit)}`)) {
        yield {
          path,
          says: `no ${nameOf(unit)}.tsx — a folder is entered through the file with its name; a module holds ${LAYOUT}`,
        };
      }
    }
  }

  *#files(module) {
    for (const file of this.tree.filesUnder(module)) {
      const { path, name } = file;
      const inModule = path.slice(module.length + 1);
      if (/^index\.tsx?$/.test(name)) {
        yield { path, says: 'no barrels inside a module; import the file by its path' };
      } else {
        const says = placeProblem(inModule);
        if (says) yield { path, says };
      }
      const frame = name.endsWith('.tsx') && strayDialog(inModule, file.text);
      if (frame) {
        yield {
          path,
          says: `draws a ${frame} — a dialog is a unit of ${module}/dialogs/, with its own mutation; whoever opens it renders it by name`,
        };
      }
    }
  }
}
