import { join } from 'node:path';
import { Rule } from '../../../lib/rule-check.mjs';
import { homeOf } from './apps.mjs';

/** What an install or a build leaves in an app: no code of ours. */
const LEFT_BY_A_TOOL = /^\.|^(node_modules|android|ios|dist|coverage)$/;

/** Declarations, such as `vite-env.d.ts`, are no code of ours either. */
const isOwnCode = ({ name, isTypeScript }) => isTypeScript && !name.endsWith('.d.ts');

/** An app owns its routes, its modules and what starts them. No rule on the layers reads the rest. */
export class StrayCode extends Rule {
  *breaches() {
    for (const app of this.tree.apps) {
      const modules = this.tree.modulesOf(app);
      for (const [name, kept] of Object.entries(app.keeps)) {
        const folder = join(app.app, name);
        for (const path of this.#withCodeIn(folder, kept)) {
          if (modules.includes(path)) continue;
          yield {
            path,
            says: `the code of ${folder} is in ${homeOf(app)}/ and in ${kept.join(', ')}, and nowhere else. What two modules use is in the platform kit. For the settings of a new tool, add the name of their file to \`keeps\` in scripts/checks/frontend/structure/apps.mjs`,
          };
        }
      }
    }
  }

  /** What `folder` holds of our code beside what it keeps, files and folders. */
  #withCodeIn(folder, kept) {
    const isOther = (name) => !kept.includes(name) && !LEFT_BY_A_TOOL.test(name);
    const { files, folders } = this.tree.entries(folder);
    const pathsOf = (names) => names.filter(isOther).map((name) => `${folder}/${name}`);
    return [
      ...pathsOf(files).filter((path) => isOwnCode(this.tree.file(path))),
      ...pathsOf(folders).filter((path) => this.tree.filesUnder(path).some(isOwnCode)),
    ];
  }
}
