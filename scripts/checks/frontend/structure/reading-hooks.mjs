/**
 * A form or a component that reads the API or the address through a hook.
 * `forms/` and `components/` are handed what they show, and so are the parts
 * that the tables of a console module share. The cruiser refuses one that
 * imports the query port or the router (`module-components-stay-pure` in the
 * console, `forms-and-components-stay-pure` on the phone), and cannot say so of
 * one that calls a hook which does: its rule on what a file reaches would refuse
 * a component that takes only the hook's type too. So this follows the hooks
 * that a file calls, its module's and the platform kit's, to the first that
 * reads.
 *
 * The cases are `reading-hooks.test.mjs`.
 */
import { basename, dirname, join } from 'node:path';
import { Rule } from '../../../lib/rule-check.mjs';
import { componentsOf } from './app-components.mjs';
import { PACKAGES } from './frontend-tree.mjs';

const PORT_OR_ROUTER =
  /^@oppenheimer\/frontend-(?:core|consumer)\/react$|^@tanstack\/react-router$|^expo-router$/;
/**
 * Hooks of the kernel's port that read neither: the words of an error, a mark on
 * what is typed, and the shared hooks that stand in for an effect.
 */
const READ_NEITHER = [
  'useErrorMessage',
  'useUnsavedInput',
  'useLatest',
  'useOncePer',
  'useOnUnmount',
  'useSubscription',
  'useTimeout',
];
const KIT = /^@oppenheimer\/frontend-(web|mobile)(?:\/(.+))?$/;
/** An import, or the line of an `index.ts` that hands names on. */
const FROM = /^(?:import|export)\s+(?!type\b)([^;]*?)\s*\bfrom\s*'([^']+)'/gm;

/** What a file takes for more than its type: where from, and the names there. */
const valuesTaken = (source) =>
  [...source.matchAll(FROM)]
    .map(([, names, from]) => ({
      from,
      names: names
        .split(/[{},]/)
        .map((name) => name.trim().split(' as ')[0])
        .filter((name) => name && !name.startsWith('type ')),
    }))
    .filter(({ names }) => names.length > 0);

/** The kernel's root is its React hooks too. */
const takesHookOfRoot = ({ from, names }) =>
  from === '@oppenheimer/frontend-core' && names.some((name) => /^use[A-Z]/.test(name));
const reads = (entry) =>
  takesHookOfRoot(entry) ||
  (PORT_OR_ROUTER.test(entry.from) && entry.names.some((name) => !READ_NEITHER.includes(name)));

function pathOf(from, importer, { alias, packages }) {
  const kit = from.match(KIT);
  if (kit) return join(packages, kit[1], 'src', kit[2] ?? '');
  return from.startsWith('@/') ? join(alias, from.slice(2)) : join(dirname(importer), from);
}

/** The files that hold what an import takes. An `index.ts` on the way hands it on from another. */
function filesOf({ from, names }, importer, places) {
  const path = pathOf(from, importer, places);
  const file = [`${path}.ts`, `${path}.tsx`].find(places.read);
  if (file) return [file];
  const index = join(path, 'index.ts');
  return valuesTaken(places.read(index) ?? '')
    .filter((entry) => entry.names.some((name) => name === '*' || names.includes(name)))
    .flatMap((entry) => filesOf({ from: entry.from, names }, index, places));
}

/** The first hook that `file` calls, itself or through another hook, and that reads. */
function readingHookOf(file, places, seen = new Set()) {
  const taken = valuesTaken(places.read(file));
  for (const hook of taken.flatMap((entry) => filesOf(entry, file, places))) {
    if (!hook.includes('/hooks/') || seen.has(hook)) continue;
    seen.add(hook);
    if (valuesTaken(places.read(hook)).some(reads)) return hook;
    const deeper = readingHookOf(hook, places, seen);
    if (deeper) return deeper;
  }
  return undefined;
}

/**
 * What is wrong with a form or a component that calls a hook which reads;
 * undefined for one that calls none. `places` says where its imports lead:
 * `alias` is the folder that `@/` stands for, `packages` the one of the platform
 * kits, and `read(path)` answers a file's source without its comments, or
 * undefined where there is no file.
 */
export function readsThroughHook(file, places) {
  const ofRoot = valuesTaken(places.read(file)).find(takesHookOfRoot);
  const hook = ofRoot ? undefined : readingHookOf(file, places);
  if (!ofRoot && !hook) return undefined;
  const named = ofRoot ? `a hook of ${ofRoot.from}` : basename(hook).replace(/\.tsx?$/, '');
  return `calls ${named}, which reads the API or the address. A form or a component that others share is handed what it shows: call it in the screen, table, section or dialog that draws this one and pass the result down, as apps/web/src/automations/tables/automations-table/automations-table.tsx does`;
}

export class ReadingHooks extends Rule {
  *breaches() {
    const read = (path) => (this.tree.has(path) ? this.tree.file(path).code : undefined);
    for (const { file, alias, takesProps } of this.tree.apps.flatMap((app) =>
      componentsOf(this.tree, app),
    )) {
      const says = takesProps && readsThroughHook(file.path, { alias, packages: PACKAGES, read });
      if (says) yield { path: file.path, says };
    }
  }
}
