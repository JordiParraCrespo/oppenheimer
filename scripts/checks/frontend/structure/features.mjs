import { Rule } from '../../../lib/rule-check.mjs';
import { misplacedIn } from './file-kinds.mjs';

export const KINDS = [
  'screens',
  'sections',
  'dialogs',
  'forms',
  'components',
  'hooks',
  'lib',
  '__tests__',
];

/** A feature of the phone app is named after a module and holds the kind directories alone. */
export class Features extends Rule {
  *breaches() {
    for (const { app, features, product, allow } of this.tree.apps.filter((one) => one.features)) {
      const root = `${app}/${features}`;
      const allowed = this.tree.modulesAllowedIn({ product, allow });
      const { files, folders } = this.tree.entries(root);
      for (const name of files) {
        yield {
          path: `${root}/${name}`,
          says: 'a feature is a directory named after a module; loose files do not belong here',
        };
      }
      for (const name of folders) {
        if (!allowed.has(name)) {
          yield {
            path: `${root}/${name}`,
            says: `not a module of @oppenheimer/frontend-core or @oppenheimer/frontend-${product}, and not on the app's allowlist (${allow.join(', ') || 'none'})`,
          };
        }
        yield* this.#kinds(`${root}/${name}`);
      }
    }
  }

  *#kinds(feature) {
    const kinds = KINDS.join(', ');
    const { files, folders } = this.tree.entries(feature);
    for (const name of files) {
      yield {
        path: `${feature}/${name}`,
        says: `a feature holds kind directories (${kinds}), not files`,
      };
    }
    for (const name of folders) {
      const path = `${feature}/${name}`;
      if (KINDS.includes(name)) yield* misplacedIn(this.tree, path);
      else yield { path, says: `not a kind directory (${kinds})` };
    }
  }
}
