import { basename } from 'node:path';
import { Rule } from '../../../lib/rule-check.mjs';
import { emptyFolder } from './api-tree.mjs';
import { DISSOLVED_DIRS, LAYERS } from './layout.mjs';

/** The files directly in `folder` that have none of the names it admits. */
export function* misnamedFiles(tree, folder, { files, what }) {
  for (const name of tree.filesIn(folder)) {
    const path = `${folder}/${name}`;
    if (name === 'index.ts') {
      yield {
        path,
        kind: 'barrel-file',
        says: 'no barrels inside a module — importers name the file they need',
      };
    } else if (!files.some((pattern) => pattern.test(name))) {
      yield {
        path,
        kind: 'file-name-not-admitted',
        says: `not a name ${basename(folder)}/ admits. It holds ${what}`,
      };
    }
  }
}

/**
 * A name a layer's files may be sorted under: what they are about, in
 * kebab-case. A bucket or a layer's name says nothing of that, and a name some
 * layer keeps for a kind of file (`events`, `prompts`) means that kind
 * wherever it stands: other checks skip or pick files by it.
 */
function isCapability(name) {
  const isKept = Object.values(LAYERS).some(({ dirs }) => dirs && name in dirs);
  return /^[a-z0-9]+(-[a-z0-9]+)*$/.test(name) && !DISSOLVED_DIRS[name] && !LAYERS[name] && !isKept;
}

/** What a folder inside a layer may hold, by the spec of the folder around it; undefined for one that has no place there. */
function specInside({ dirs, files, grouped, nested }, name) {
  if (dirs?.[name]) return dirs[name];
  return grouped && isCapability(name) ? { files } : nested;
}

/** A layer holds the files and the folders that the layout names for it. */
export class LayerFiles extends Rule {
  *breaches() {
    for (const { path, spec } of this.tree.layers)
      if (!spec.slices) yield* this.#folder(path, spec);
  }

  *#folder(folder, spec) {
    yield* misnamedFiles(this.tree, folder, spec);
    for (const name of this.tree.foldersIn(folder)) {
      const path = `${folder}/${name}`;
      const inside = specInside(spec, name);
      if (!inside) yield this.#notAdmitted(path, folder, spec);
      else if (this.tree.isEmpty(path)) yield emptyFolder(path);
      else yield* this.#folder(path, { what: spec.what, ...inside });
    }
  }

  #notAdmitted(path, folder, { dirs }) {
    if (!dirs) {
      return {
        path,
        kind: 'layer-too-deep',
        says: `${basename(folder)}/ holds files and no folders`,
      };
    }
    const names = Object.keys(dirs).join(', ') || 'nothing';
    return {
      path,
      kind: 'layer-dir-not-admitted',
      says: `${basename(folder)}/ nests ${names} and nothing else`,
    };
  }
}
