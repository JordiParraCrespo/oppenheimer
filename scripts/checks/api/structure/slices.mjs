import { basename } from 'node:path';
import { Rule } from '../../../lib/rule-check.mjs';
import { emptyFolder } from './api-tree.mjs';
import { misnamedFiles } from './layer-files.mjs';

const CONTROLLER = '.http.controller.ts';
const KEBAB_CASE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

/** What a file of a slice may end in, by what the slice is. */
const endingsOf = (kind) => [`.${kind}.ts`, `.${kind}-handler.ts`, CONTROLLER, '.request.dto.ts'];

/** `commands/<use-case>/` and `queries/<use-case>/`: a folder is one use case, and its files are named after it. */
export class Slices extends Rule {
  *breaches() {
    for (const { path: layer, spec } of this.tree.layers) {
      if (!spec.slices) continue;
      for (const name of this.tree.filesIn(layer)) {
        yield {
          path: `${layer}/${name}`,
          kind: 'loose-file-in-slice-root',
          says: `${basename(layer)}/ holds one directory per use case, not files. Move it into ${layer}/<use-case>/`,
        };
      }
      for (const slice of this.tree.foldersIn(layer)) {
        yield* this.#slice(`${layer}/${slice}`, spec.slices);
      }
    }
  }

  *#slice(path, kind) {
    if (!KEBAB_CASE.test(basename(path))) {
      yield {
        path,
        kind: 'slice-name-not-kebab',
        says: 'a use case is named in kebab-case after what it does (verb first)',
      };
    }
    if (this.tree.isEmpty(path)) {
      yield emptyFolder(path);
      return;
    }
    yield* this.#reach(path, kind);
    yield* this.#names(path, kind);
    yield* this.#folders(path);
  }

  /** A message and its handler come as a pair, and something reaches them. */
  *#reach(path, kind) {
    const slice = basename(path);
    const names = this.tree.filesIn(path);
    const [message, handler] = endingsOf(kind).map((ending) => slice + ending);
    const [hasMessage, hasHandler, hasController] = [message, handler, slice + CONTROLLER].map(
      (name) => names.includes(name),
    );
    if (hasMessage && !hasHandler) {
      yield {
        path,
        kind: 'message-without-handler',
        says: `has ${message} but no ${handler} to handle it`,
      };
    }
    if (hasHandler && !hasMessage) {
      yield {
        path,
        kind: 'handler-without-message',
        says: `has ${handler} but no ${message} for it to handle`,
      };
    }
    if (!hasController && !hasHandler) {
      yield {
        path,
        kind: 'unreachable-slice',
        says: `neither a controller nor a handler — nothing can reach this slice. A controller-only slice is one that dispatches another slice's ${kind}`,
      };
    }
  }

  *#names(folder, kind) {
    const endings = endingsOf(kind);
    for (const name of this.tree.filesIn(folder)) {
      const path = `${folder}/${name}`;
      const ending = endings.find((one) => name.endsWith(one));
      const expected = basename(folder) + ending;
      if (!ending) {
        yield {
          path,
          kind: 'file-not-in-slice-contract',
          says: `a ${kind} slice holds only ${endings.join(', ')} (and __tests__/)`,
        };
      } else if (name !== expected) {
        yield {
          path,
          kind: 'file-not-named-after-slice',
          says: `every file in a slice is named after the slice — expected ${expected}`,
        };
      }
    }
  }

  *#folders(folder) {
    for (const name of this.tree.foldersIn(folder)) {
      const path = `${folder}/${name}`;
      if (name === '__tests__') {
        yield* misnamedFiles(this.tree, path, { files: [/\.spec\.ts$/], what: 'specs' });
      } else {
        yield {
          path,
          kind: 'slice-not-flat',
          says: 'a slice is flat; its only sub-directory is __tests__/',
        };
      }
    }
  }
}
