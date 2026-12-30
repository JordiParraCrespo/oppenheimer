import { INNER } from '../../../../packages/tsconfig/depcruise/api-modules.cjs';
import { Rule } from '../../../lib/rule-check.mjs';
import { emptyFolder, isInner } from './api-tree.mjs';
import { DISSOLVED_DIRS, LAYERS } from './layout.mjs';

/** A module holds layers, and, unless it is inside another, a `modules/` of smaller ones. */
export class ModuleFolders extends Rule {
  *breaches() {
    for (const module of this.tree.modules) {
      for (const name of this.tree.foldersIn(module)) {
        const path = `${module}/${name}`;
        if (name === INNER) yield* this.#innerModules(module, path);
        else yield* this.#layer(module, name, path);
      }
    }
  }

  *#innerModules(module, path) {
    if (isInner(module)) {
      yield {
        path,
        kind: 'module-too-deep',
        says: `a module inside another holds none itself. Put it beside this one, in the ${INNER}/ around both`,
      };
      return;
    }
    if (this.tree.isEmpty(path)) yield emptyFolder(path);
    for (const name of this.tree.filesIn(path)) {
      yield {
        path: `${path}/${name}`,
        kind: 'loose-file-among-modules',
        says: `${INNER}/ holds modules, one directory each, and no files`,
      };
    }
  }

  *#layer(module, name, path) {
    if (DISSOLVED_DIRS[name]) {
      yield { path, kind: 'dissolved-directory', says: DISSOLVED_DIRS[name] };
    } else if (!LAYERS[name]) {
      const orModules = isInner(module) ? '' : `, and smaller modules in ${INNER}/`;
      yield {
        path,
        kind: 'not-a-layer',
        says: `not a layer. A module holds ${Object.keys(LAYERS).join(', ')}${orModules}`,
      };
    } else if (this.tree.isEmpty(path)) {
      yield emptyFolder(path);
    }
  }
}
