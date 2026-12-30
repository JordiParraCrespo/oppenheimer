import { Rule } from '../../../lib/rule-check.mjs';
import { APPS, KITS } from './apps.mjs';
import { PACKAGES } from './frontend-tree.mjs';

const SURFACES = [...APPS.map(({ app }) => app), PACKAGES, ...KITS.map(({ kit }) => kit)];

/** Every workspace package is documented, and each frontend surface says how it is built. */
export class PackageDocuments extends Rule {
  *breaches() {
    for (const path of this.tree.packages) {
      for (const name of ['README.md', 'AGENTS.md']) {
        if (!this.tree.has(`${path}/${name}`))
          yield { path, says: `missing ${name} — every workspace package carries one` };
      }
      const map = `${path}/AGENTS.md`;
      if (this.tree.has(map) && !/\.agents\/rules\/[a-z-]+\.md/.test(this.tree.file(map).text)) {
        yield {
          path: map,
          says: 'links no rule file under .agents/rules/ — an AGENTS.md is a map to the rules, not a copy of them',
        };
      }
    }
    for (const path of SURFACES) {
      if (this.tree.has(path) && !this.tree.has(`${path}/ARCHITECTURE.md`))
        yield {
          path,
          says: 'missing ARCHITECTURE.md — the layer model and the cookbook live there',
        };
    }
  }
}
