import { Rule } from '../../../lib/rule-check.mjs';
import { KITS } from './apps.mjs';
import { misplacedIn } from './file-kinds.mjs';

/**
 * A kit's concern is laid out like a feature: kind directories of files, and
 * the `index.ts` that other concerns meet it at.
 */
export class KitConcerns extends Rule {
  *breaches() {
    for (const { kit, kinds, also } of KITS) {
      const src = `${kit}/src`;
      const { files, folders } = this.tree.entries(src);
      for (const name of files) {
        // The specs of several concerns share a `*.spec-support.ts`, so none of them can hold it.
        if (name === 'index.ts' || name.endsWith('.spec-support.ts')) continue;
        yield {
          path: `${src}/${name}`,
          says: 'a file in no concern, so no rule on the layers reads it; move it into one',
        };
      }
      for (const name of folders) {
        yield* this.#concern(src, name, [...kinds, ...(also?.[name] ?? [])]);
      }
    }
  }

  *#concern(src, concern, kinds) {
    const path = `${src}/${concern}`;
    // One of declarations alone (`types/`, which types another library) is no concern.
    if (this.tree.filesUnder(path).every(({ name }) => name.endsWith('.d.ts'))) return;
    const { files, folders } = this.tree.entries(path);
    if (!files.includes('index.ts')) {
      yield {
        path,
        says: `a concern has an index.ts that names what is public, the only file another concern imports (${src}/forms/index.ts)`,
      };
    }
    for (const name of files.filter((one) => one !== 'index.ts')) {
      yield {
        path: `${path}/${name}`,
        says: `a file in no kind directory (${kinds.join(', ')})`,
      };
    }
    for (const name of folders) {
      if (kinds.includes(name)) {
        yield* misplacedIn(this.tree, `${path}/${name}`, { isKit: true });
      } else {
        yield {
          path: `${path}/${name}`,
          says: `not a kind directory of this concern (${kinds.join(', ')}); a second subject is a concern of its own, beside ${concern}/`,
        };
      }
    }
  }
}
