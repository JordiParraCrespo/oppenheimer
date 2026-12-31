import { join } from 'node:path';
import { Rule } from '../../../lib/rule-check.mjs';
import { homeOf } from './apps.mjs';

/**
 * An app's `lib/` is configuration: the DI container, the auth client, the
 * nav, the query client. A helper there is a helper the kit should ship.
 */
export class AppConfig extends Rule {
  *breaches() {
    for (const app of this.tree.apps) {
      const { folder, files } = app.config;
      for (const { path, name } of this.tree.filesUnder(join(app.app, folder))) {
        if (files.includes(name)) continue;
        yield {
          path,
          says: `this app's lib/ holds only ${files.join(', ')}. A helper two modules use belongs in the platform kit; one module's belongs in a lib/ of ${homeOf(app)}/`,
        };
      }
    }
  }
}
