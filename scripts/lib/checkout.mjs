/** A checkout of the repository as a script reads it: by path from its root, never from where it was started. */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** This repository. `fileURLToPath` and not `.pathname`, which breaks where the path has a space in it. */
export const ROOT = fileURLToPath(new URL('../..', import.meta.url)).replace(/\/$/, '');

/** What an install or a build leaves beside the code, by names that no module of ours has. */
const NOT_SOURCE = new Set(['.git', 'node_modules', 'dist', '.expo', '.next']);
const LARGEST_LISTING_BYTES = 64 * 1024 * 1024;

export class Checkout {
  constructor(root = ROOT) {
    this.root = root;
  }

  path(file) {
    return join(this.root, file);
  }

  has(file) {
    return existsSync(this.path(file));
  }

  text(file) {
    return readFileSync(this.path(file), 'utf8');
  }

  json(file) {
    return JSON.parse(this.text(file));
  }

  /** The names of the files and of the folders directly in `folder`, each in order. */
  entries(folder) {
    const entries = readdirSync(this.path(folder), { withFileTypes: true });
    const [folders, files] = [true, false].map((isFolder) =>
      entries
        .filter((entry) => entry.isDirectory() === isFolder)
        .map(({ name }) => name)
        .sort(),
    );
    return { files, folders };
  }

  /** The files under `folder`, in order, less what a tool left there. A folder that is not there is an error, not an empty one: whoever reads a list of folders would pass over one that moved. */
  filesUnder(folder = '.') {
    const entries = readdirSync(this.path(folder), { withFileTypes: true });
    return entries
      .flatMap((entry) => {
        const file = join(folder, entry.name);
        if (!entry.isDirectory()) return [file];
        return NOT_SOURCE.has(entry.name) ? [] : this.filesUnder(file);
      })
      .sort();
  }

  /** The files under `paths` that git tracks, all of them without one; with `isNewIncluded`, also those not yet added. */
  tracked(paths = [], { isNewIncluded = false } = {}) {
    const isNew = isNewIncluded ? ['--cached', '--others', '--exclude-standard'] : [];
    return this.git('ls-files', '-z', ...isNew, '--', ...paths)
      .split('\0')
      .filter(Boolean);
  }

  git(...args) {
    return execFileSync('git', args, {
      cwd: this.root,
      encoding: 'utf8',
      maxBuffer: LARGEST_LISTING_BYTES,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  }
}
