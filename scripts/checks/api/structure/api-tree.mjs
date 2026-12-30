import { INNER, MODULE, modulesIn } from '../../../../packages/tsconfig/depcruise/api-modules.cjs';
import { SourceFile } from '../../../lib/source-file.mjs';
import { LAYERS } from './layout.mjs';

const MODULE_OF = new RegExp(`^(${MODULE})/`);

/** Whether the module of this path is inside another one, and so holds none itself. */
export const isInner = (module) => module.includes(`/${INNER}/`);

/** The source of the API as its rules read it. Every path is from the root of the repository. */
export class ApiTree {
  #checkout;
  #files;

  /** `ledger` and `clockReads` are the lists that the rules hold to the code. */
  constructor(checkout, src, { ledger, clockReads }) {
    this.#checkout = checkout;
    this.src = src;
    this.ledger = ledger;
    this.clockReads = clockReads;
    this.modules = modulesIn(checkout.path(src)).map((name) => `${src}/${name}`);
  }

  filesIn(folder) {
    return this.#checkout.entries(folder).files;
  }

  foldersIn(folder) {
    return this.#checkout.entries(folder).folders;
  }

  /** Whether no file is under `folder`: it is a placeholder, and holds nothing that a rule could read. */
  isEmpty(folder) {
    return this.#checkout.filesUnder(folder).length === 0;
  }

  /** Each layer that a module has and that holds something, with what the layout says of it. */
  get layers() {
    return this.modules.flatMap((module) =>
      this.foldersIn(module)
        .filter((name) => LAYERS[name] && !this.isEmpty(`${module}/${name}`))
        .map((name) => ({ path: `${module}/${name}`, spec: LAYERS[name] })),
    );
  }

  /** Every TypeScript file, those of no module among them. */
  get files() {
    this.#files ??= this.#checkout
      .filesUnder(this.src)
      .filter((path) => path.endsWith('.ts'))
      .map((path) => new SourceFile(this.#checkout, path));
    return this.#files;
  }

  /** The files of the modules. One in a `modules/`, beside those it holds, is of none. */
  get moduleFiles() {
    const folders = new Set(this.modules);
    return this.files.filter(({ path }) => folders.has(this.#moduleOf(path)));
  }

  #moduleOf(path) {
    const [, module] = MODULE_OF.exec(path.slice(this.src.length + 1)) ?? [];
    return `${this.src}/${module}`;
  }
}

/** What an empty folder breaks, in whichever rule comes upon it. */
export const emptyFolder = (path) => ({
  path,
  kind: 'empty-directory',
  says: 'empty. A directory appears once it has something to hold — delete it',
});
