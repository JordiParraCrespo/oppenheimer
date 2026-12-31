/**
 * What a practice finds in files written in a test, by path:
 *
 *   hitsIn(practice, { 'apps/api/src/users/domain/a.policy.ts': 'const x = …' })
 *
 * answers `['apps/api/src/users/domain/a.policy.ts:1']`. The path matters: a
 * practice reads only the files it is about. A third argument holds the files
 * as they were before the branch, for a practice that compares the two.
 */
import { fileURLToPath } from 'node:url';
import {
  compare,
  countByFile,
  findHits,
  ledgerIn,
  loadPractices,
} from '../../checks/repo/practices.mjs';
import { checkoutTree } from './checkout.mjs';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));

/** What `checkoutTree` answers, over files held in memory; `before` holds the ones that were there. */
export function memoryTree(files, before = {}) {
  const paths = Object.keys(files);
  return {
    paths,
    read: (path) => files[path] ?? null,
    list: (prefix) => paths.filter((path) => path.startsWith(prefix)),
    changed: () => paths.filter((path) => files[path] !== before[path]),
    removed: () => Object.keys(before).filter((path) => !paths.includes(path)),
    before: (path) => before[path] ?? null,
    treeBefore: () => memoryTree(before, before),
  };
}

export function hitsIn(practice, files, before) {
  return findHits([practice], memoryTree(files, before)).map(({ path, line }) => `${path}:${line}`);
}

/** What is said of each hit, in order. */
export const saidIn = (practice, files, before) =>
  findHits([practice], memoryTree(files, before)).map(({ what }) => what);

/** The lines hit in one file, for a practice that reads `path`. */
export function linesIn(practice, path, text) {
  return findHits([practice], memoryTree({ [path]: text })).map(({ line }) => line);
}

/**
 * What a run of the practices would refuse if a branch had just written these files into this
 * checkout, each hit with what to write instead.
 */
export async function refusedIn(files) {
  const written = memoryTree(files);
  const checkout = checkoutTree(ROOT);
  const tree = {
    ...written,
    read: (path) => written.read(path) ?? checkout.read(path),
    before: checkout.read,
    treeBefore: () => checkout,
    list: (prefix) => [...new Set([...checkout.list(prefix), ...written.list(prefix)])],
  };
  const practices = (await loadPractices()).filter(({ reads }) => written.paths.some(reads));
  const hits = findHits(practices, tree);
  return practices.flatMap(({ id, fix }) => {
    const own = hits.filter(({ practice }) => practice === id);
    const { over } = compare(countByFile(own), ledgerIn(checkout, id));
    return own.filter(({ path }) => over.includes(path)).map((hit) => ({ ...hit, fix }));
  });
}
