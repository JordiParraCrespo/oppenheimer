import { createRequire } from 'node:module';
import { join } from 'node:path';
import { modulesIn, unitsIn } from '../../../../packages/tsconfig/depcruise/frontend-modules.cjs';
import { SourceFile } from '../../../lib/source-file.mjs';
import { APPS } from './apps.mjs';

const require = createRequire(import.meta.url);

export const PACKAGES = 'packages/frontend';
/** The folders that a package is directly in. */
const PACKAGE_ROOTS = [
  'apps',
  'packages',
  'packages/backend',
  'packages/frontend/design-system',
  PACKAGES,
  'packages/go',
];
const SPEC = /\.(?:spec|test)\.tsx?$/;

/** A file of an app or a package, with what most rules ask of one. */
class FrontendFile extends SourceFile {
  /** The source less its comments. */
  get code() {
    return this.text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
  }

  get isTypeScript() {
    return /\.tsx?$/.test(this.name);
  }

  get isSpec() {
    return SPEC.test(this.name);
  }
}

/** The apps and the packages as the rules read them. Every path is from the root of the repository. */
export class FrontendTree {
  #checkout;
  #files = new Map();

  constructor(checkout, { slabDebt }) {
    this.#checkout = checkout;
    this.slabDebt = slabDebt;
    this.apps = APPS.filter(({ app }) => checkout.has(app));
  }

  has(path) {
    return this.#checkout.has(path);
  }

  /** Whether a `.tsx` or a `.ts` file is at `path`, which is written without its extension. */
  hasModule(path) {
    return ['tsx', 'ts'].some((extension) => this.has(`${path}.${extension}`));
  }

  /** The names directly in `folder`; none where it is not there, as a folder that an app may leave out is not. */
  entries(folder) {
    return this.has(folder) ? this.#checkout.entries(folder) : { files: [], folders: [] };
  }

  file(path) {
    return new FrontendFile(this.#checkout, path);
  }

  /** Every file under `folder`; none where it is not there. */
  filesUnder(folder) {
    if (!this.has(folder)) return [];
    if (!this.#files.has(folder)) {
      this.#files.set(
        folder,
        this.#checkout.filesUnder(folder).map((path) => this.file(path)),
      );
    }
    return this.#files.get(folder);
  }

  /** The TypeScript under `folder`, less the specs and what is only for them. */
  sources(folder) {
    return this.filesUnder(folder).filter(
      (file) => file.isTypeScript && !file.isSpec && !file.path.includes('/__tests__/'),
    );
  }

  sourcesOfApp({ app, folders }) {
    return folders.flatMap((folder) => this.sources(join(app, folder)));
  }

  get appSources() {
    return this.apps.flatMap((app) => this.sourcesOfApp(app));
  }

  /** The sources in `folder` of each frontend package. */
  packageSources(folder) {
    return this.entries(PACKAGES).folders.flatMap((name) =>
      this.sources(`${PACKAGES}/${name}/${folder}`),
    );
  }

  /** The sources of the apps and of the frontend packages. */
  get allSources() {
    return [...this.appSources, ...this.packageSources('src')];
  }

  /** The names that a module of an app may take: a domain module's, or one the app has on its list. */
  modulesAllowedIn({ product, allow }) {
    const domain = ['core', product].flatMap(
      (name) => this.entries(`${PACKAGES}/${name}/src/modules`).folders,
    );
    // `core` is the kernel's own wiring (errors, storage), not something an app renders.
    return new Set([...domain.filter((name) => name !== 'core'), ...allow]);
  }

  /** The modules directly under an app's `src`, by path; an app that keeps features has none. */
  modulesOf({ app, src }) {
    if (!src) return [];
    return modulesIn(this.#checkout.path(join(app, src))).map((name) => join(app, src, name));
  }

  /** What an app's `units.cjs` declares for its units. */
  declaredUnitsOf({ app }) {
    const manifest = `${app}/units.cjs`;
    return this.has(manifest) ? require(this.#checkout.path(manifest)) : {};
  }

  /** The folder units of a module, nested ones included, by their path in it. */
  unitsOf(module) {
    return unitsIn(this.#checkout.path(module));
  }

  /** Every workspace package, by path. */
  get packages() {
    return PACKAGE_ROOTS.flatMap((root) =>
      this.entries(root)
        .folders.map((name) => `${root}/${name}`)
        .filter((path) => this.has(`${path}/package.json`)),
    );
  }
}
