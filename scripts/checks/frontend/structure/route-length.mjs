import { join } from 'node:path';
import { Rule } from '../../../lib/rule-check.mjs';
import { homeOf } from './apps.mjs';

const LINE_CAP = 120;

/** A route file composes; past the cap it contains. */
export class RouteLength extends Rule {
  *breaches() {
    for (const app of this.tree.apps) {
      for (const file of this.tree.filesUnder(join(app.app, app.routes))) {
        if (!file.isTypeScript || file.name.endsWith('.gen.ts')) continue;
        if (file.lineCount <= LINE_CAP) continue;
        yield {
          path: file.path,
          says: `${file.lineCount} lines; a route file composes (cap ${LINE_CAP}). Move the body into ${homeOf(app)}/screens/`,
        };
      }
    }
  }
}
