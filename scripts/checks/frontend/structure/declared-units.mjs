import { join } from 'node:path';
import { Rule } from '../../../lib/rule-check.mjs';

/** An app's `units.cjs` names only units and files that exist. */
export class DeclaredUnits extends Rule {
  *breaches() {
    for (const app of this.tree.apps) {
      const path = `${app.app}/units.cjs`;
      const units = this.tree
        .modulesOf(app)
        .flatMap((module) => this.tree.unitsOf(module).map((unit) => `${module}/${unit}`));
      for (const [unit, declared] of Object.entries(this.tree.declaredUnitsOf(app))) {
        const folder = join(app.app, app.src, unit);
        if (!units.includes(folder)) {
          yield { path, says: `'${unit}' is not a folder unit of a module` };
          continue;
        }
        const { exposes = [], reads = [] } = declared;
        for (const file of [...exposes, ...reads]) {
          if (this.tree.hasModule(`${folder}/${file}`)) continue;
          yield { path, says: `'${unit}' declares ${file}, which it does not hold` };
        }
      }
    }
  }
}
