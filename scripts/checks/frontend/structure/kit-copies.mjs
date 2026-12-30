import { join } from 'node:path';
import { Rule } from '../../../lib/rule-check.mjs';
import { PACKAGES } from './frontend-tree.mjs';

/** An app never re-creates a file that its platform kit ships. */
export class KitCopies extends Rule {
  *breaches() {
    for (const { app, features, src, kit } of this.tree.apps) {
      const shipped = this.#namesIn(kit);
      const modules = features ? [join(app, features)] : this.tree.modulesOf({ app, src });
      const own = [...modules, `${app}/src/components`, `${app}/components`];
      for (const { path, name } of own.flatMap((folder) => this.tree.filesUnder(folder))) {
        if (!shipped.has(name)) continue;
        yield {
          path,
          says: `@oppenheimer/frontend-${kit} already ships ${name}; import it from the kit instead of keeping a copy`,
        };
      }
    }
  }

  #namesIn(kit) {
    const files = this.tree
      .filesUnder(`${PACKAGES}/${kit}/src`)
      .filter(
        ({ name, isTypeScript, isSpec }) => isTypeScript && !isSpec && !name.endsWith('.d.ts'),
      );
    return new Set(files.map(({ name }) => name).filter((name) => name !== 'index.ts'));
  }
}
