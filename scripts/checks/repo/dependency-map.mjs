#!/usr/bin/env node
/**
 * Which workspace package may depend on which is written down in
 * `scripts/checks/repo/dependency-map.json`, as `apps/api/module-graph.json` does for the
 * API's modules. A `workspace:` dependency the map does not list fails, in any
 * dependency group, so a new one between packages is a reviewed line there
 * rather than one more line of a `package.json`; so does a package the map
 * does not name. A listed dependency nobody declares any more fails too, and
 * is deleted.
 *
 * It reads what each `package.json` declares, not the imports: pnpm links a
 * package only what it declares, so an import by name cannot get ahead of the
 * map. One by path can: two files of `e2e` read `shared` and the console so.
 * `@oppenheimer/tsconfig` is everybody's and needs no entry.
 *
 *   node scripts/checks/repo/dependency-map.mjs
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Check } from '../../lib/check.mjs';

const MAP = 'scripts/checks/repo/dependency-map.json';
const SCOPE = '@oppenheimer/';
const EVERYBODYS = 'tsconfig';
const GROUPS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'];

/** The workspace packages a `package.json` declares, by name without the scope. */
function declared(manifest) {
  const names = GROUPS.flatMap((group) => Object.entries(manifest[group] ?? {}))
    .filter(([, version]) => version.startsWith('workspace:'))
    .map(([name]) => name.replace(SCOPE, ''));
  return new Set(names.filter((name) => name !== EVERYBODYS));
}

/**
 * Compare the packages' manifests (`manifestIn`) with the map. Returns the
 * failures, one sentence each.
 */
export function checkDependencyMap(manifests, map) {
  const errors = manifests
    .filter(({ name }) => !name)
    .map(({ file, unread = 'it has no "name"' }) => {
      return `${file} cannot be held to ${MAP}: ${unread}. Mend it, or delete it if it is no package`;
    });
  const actual = new Map(
    manifests
      .filter(({ name }) => name)
      .map((manifest) => [manifest.name.replace(SCOPE, ''), declared(manifest)])
      .filter(([name]) => name !== EVERYBODYS),
  );
  for (const [name, dependencies] of actual) {
    if (!(name in map)) {
      errors.push(`${name} is not in ${MAP}: add it, with the packages it may depend on`);
      continue;
    }
    for (const to of dependencies) {
      if (map[name].includes(to)) continue;
      errors.push(
        `${name} now depends on ${to}, which ${MAP} does not list. Which package may depend on which is a decision of the architecture (AGENTS.md#Monorepo map): add "${to}" under "${name}" and say why in the pull request, or do without it`,
      );
    }
  }
  for (const [name, dependencies] of Object.entries(map)) {
    if (!actual.has(name)) {
      errors.push(`${MAP} names ${name}, which is no workspace package any more: delete it`);
      continue;
    }
    for (const to of dependencies) {
      if (actual.get(name).has(to)) continue;
      errors.push(`${MAP} lists ${name} → ${to}, which its package.json no longer has: delete it`);
    }
  }
  return errors;
}

/** A `package.json`, with the `file` it is and, when it cannot be read, why it is `unread`. */
export function manifestIn(directory, file) {
  try {
    return { ...JSON.parse(readFileSync(join(directory, file), 'utf8')), file };
  } catch (error) {
    return { file, unread: error.message };
  }
}

export class DependencyMap extends Check {
  name = 'Dependency map';

  problems() {
    return checkDependencyMap(this.#manifests(), this.#listed());
  }

  summary() {
    const edges = Object.values(this.#listed()).flat().length;
    return `${edges} dependencies between packages, each declared and listed`;
  }

  #listed() {
    return this.checkout.json(MAP).packages;
  }

  /** Every workspace package's `package.json` that is on disk: a new one before it is committed too. */
  #manifests() {
    return this.checkout
      .tracked(['*/package.json'], { isNewIncluded: true })
      .filter((file) => !file.includes('__fixtures__') && this.checkout.has(file))
      .map((file) => manifestIn(this.checkout.root, file));
  }
}

await DependencyMap.runIfMain(import.meta.url);
