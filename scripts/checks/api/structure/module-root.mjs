import { basename } from 'node:path';
import { INNER } from '../../../../packages/tsconfig/depcruise/api-modules.cjs';
import { Rule } from '../../../lib/rule-check.mjs';
import { ROOT_FILES } from './layout.mjs';

/** What is often left at the root of a module, and where it goes. The first that fits speaks. */
const MISPLACED = [
  {
    ending: '.mapper.ts',
    kind: 'mapper-at-module-root',
    says: () =>
      "a mapper is in the layer it serves. The one between rows and the domain is database/*.mapper.ts, the one that builds the answer is dtos/*-response.mapper.ts, and the one that reads a vendor's answer is infrastructure/*.mapper.ts",
  },
  {
    ending: '.mappers.ts',
    kind: 'plural-mappers-file',
    says: (name) =>
      `one mapper per aggregate, named for it and in the layer it serves — database/${basename(name, '.mappers.ts')}.mapper.ts, not a bag of functions`,
  },
  {
    ending: '.service.ts',
    kind: 'service-at-module-root',
    says: () =>
      'a module has no service. Each thing it does is a use case under commands/<use-case>/ or queries/<use-case>/; what it calls out to is a port plus an adapter in infrastructure/',
  },
  {
    ending: '.controller.ts',
    kind: 'controller-at-module-root',
    says: () =>
      'a controller serves exactly one use case and lives with it, as commands/<use-case>/<use-case>.http.controller.ts',
  },
  {
    ending: '',
    kind: 'unknown-root-file',
    says: () =>
      `a module root carries only ${ROOT_FILES.map((ending) => `*${ending}`).join(', ')}. Everything else names the layer it is in`,
  },
];

/** The root of a module is its wiring, and nothing that belongs to a layer. */
export class ModuleRoot extends Rule {
  *breaches() {
    for (const module of this.tree.modules) {
      const names = this.tree.filesIn(module);
      yield* this.#moduleFile(
        module,
        names.filter((name) => name.endsWith('.module.ts')),
      );
      for (const name of names) {
        if (ROOT_FILES.some((ending) => name.endsWith(ending))) continue;
        const { kind, says } = MISPLACED.find(({ ending }) => name.endsWith(ending));
        yield { path: `${module}/${name}`, kind, says: says(name) };
      }
    }
  }

  *#moduleFile(path, found) {
    if (found.length === 0) {
      yield {
        path,
        kind: 'no-module-file',
        says: `no *.module.ts — a directory under src/ or in a module's ${INNER}/ is a module or it is not a directory`,
      };
    }
    if (found.length > 1) {
      yield {
        path,
        kind: 'multiple-module-files',
        says: `${found.join(', ')} — one module per directory; split it or merge them`,
      };
    }
  }
}
