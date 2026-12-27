import { existsSync, globSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

/**
 * The monorepo's packages, and the source file behind an import. A package is
 * consumed through its `dist`; here an import of one leads to the `src` file the
 * build would have come from, whether or not the package is built.
 */

const WORKSPACES = ['apps/*', 'packages/*', 'packages/backend/*', 'packages/frontend/*'];
const EXTENSIONS = ['.ts', '.tsx', '/index.ts', '/index.tsx'];

/** @returns the packages as `{ name, dir, exports, uses }`, with absolute directories */
export function readWorkspace(root) {
  const packages = [...WORKSPACES, 'packages/frontend/design-system/*']
    .flatMap((pattern) => globSync(`${pattern}/package.json`, { cwd: root }))
    .map((path) => {
      const manifest = JSON.parse(readFileSync(join(root, path), 'utf8'));
      return {
        name: manifest.name,
        dir: join(root, dirname(path)),
        exports: manifest.exports ?? { '.': manifest.main },
        uses: Object.keys({ ...manifest.dependencies, ...manifest.devDependencies }),
      };
    });
  return { root, packages };
}

/** The packages that depend on `owner`, however far away. */
export function dependantsOf({ packages }, owner) {
  const reached = new Set([owner]);
  for (const { name } of reached) {
    for (const user of packages) if (user.uses.includes(name)) reached.add(user);
  }
  reached.delete(owner);
  return [...reached];
}

/** The package a file belongs to, or undefined. */
export function packageOf({ packages }, file) {
  return packages
    .filter(({ dir }) => file.startsWith(`${dir}/`))
    .sort((a, b) => b.dir.length - a.dir.length)[0];
}

const SPECIFIER = /\b(?:from|import|require|mock|importActual)\s*\(?\s*['"]([^'"\n]+)['"]/g;

/** What the text of a module imports, by the name it gives. */
export const specifiersIn = (text) =>
  [...text.matchAll(SPECIFIER)].map(([, specifier]) => specifier);

const isFile = (path) => statSync(path, { throwIfNoEntry: false })?.isFile() ?? false;

function sourceFile(path) {
  if (isFile(path)) return path;
  const bare = path.replace(/\.[cm]?jsx?$/, '');
  return EXTENSIONS.map((extension) => bare + extension).find(isFile);
}

/** The file an `exports` entry names for a subpath, with its `*` filled in. */
function exportedPath(exports, subpath) {
  for (const [pattern, target] of Object.entries(exports)) {
    const path = typeof target === 'string' ? target : (target?.import ?? target?.default);
    if (typeof path !== 'string') continue;
    if (pattern === subpath) return path;
    const [before, after] = pattern.split('*');
    if (after === undefined || !subpath.startsWith(before) || !subpath.endsWith(after)) continue;
    return path.replaceAll('*', subpath.slice(before.length, subpath.length - after.length));
  }
  return undefined;
}

const ofBuild = (path) => path.replace(/^\.\/dist\/(esm\/)?/, './src/');

/** The workspace source file `specifier` leads to from `importer`, or undefined. */
export function sourceBehind(workspace, specifier, importer) {
  if (specifier.startsWith('.')) return sourceFile(resolve(dirname(importer), specifier));
  if (specifier.startsWith('@/')) {
    const app = packageOf(workspace, importer);
    return app && sourceFile(join(app.dir, 'src', specifier.slice(2)));
  }
  const target = workspace.packages.find(
    ({ name }) => specifier === name || specifier.startsWith(`${name}/`),
  );
  if (!target) return undefined;
  const path = exportedPath(target.exports, `.${specifier.slice(target.name.length)}`);
  return path && sourceFile(join(target.dir, ofBuild(path)));
}

export const hasBuild = (dir) => existsSync(join(dir, 'dist'));
