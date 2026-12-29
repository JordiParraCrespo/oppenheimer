/**
 * What a change adds to a list that was there: a field to a type, a state to the
 * copy, a file to a folder, a route to a resource. Each comes with its siblings,
 * because a sentence that names those and not it is where a list has stopped
 * being whole.
 */
import { listsIn } from './lists.mjs';

/** One added name is no news of a list that had fewer than this. */
const FEWEST_SIBLINGS = 2;

/**
 * `{ of, name, path, added, siblings }` for each list that gained one: the
 * `fields` of `HostEntity`, the `files` of a folder, the `routes` of `sessions`,
 * with `path` where it is.
 */
export function additionsIn({ tree, touched }) {
  const lists = [
    ...touched.flatMap((path) => namesGained(path, tree.before(path), tree.read(path))),
    ...filesGained(tree, touched),
    ...routesGained(tree, touched),
  ];
  return lists.filter(
    ({ added, siblings }) => added.length > 0 && siblings.length >= FEWEST_SIBLINGS,
  );
}

/** The lists a file declares that have a name they did not have before. */
function namesGained(path, before, now) {
  if (before === null || now === null) return [];
  const had = listsIn(path, before);
  return [...listsIn(path, now)]
    .filter(([key]) => had.has(key))
    .map(([key, { of, name, members }]) => ({
      of,
      name,
      path,
      added: [...members].filter((member) => !had.get(key).members.has(member)),
      siblings: [...members].filter((member) => had.get(key).members.has(member)),
    }));
}

const folderOf = (path) => path.split('/').slice(0, -1).join('/');
const lastOf = (path) => path.split('/').at(-1);

/** Folders where one file more is no news: nobody lists what is in them. */
const isDated = (path) => /^\.changeset\/|(^|\/)migrations\//.test(path);

/** New files, and new folders, beside the ones that were there. */
function filesGained(tree, touched) {
  const isNew = (path) => tree.before(path) === null && tree.read(path) !== null;
  const added = new Set(touched.filter((path) => isNew(path) && !isDated(path)));
  const there = whatIsIn(tree.list('').filter((path) => !added.has(path)));
  const isThere = (folder) => there.files.has(folder) || there.folders.has(folder);
  const entries = new Set([...added].map((path) => highestNew(path, isThere)));
  return [...Map.groupBy(entries, folderOf)].flatMap(([folder, inIt]) => {
    const { files = [], folders = [] } = Object.groupBy(inIt, (entry) =>
      added.has(entry) ? 'files' : 'folders',
    );
    const list = (of, gained) => ({
      of,
      name: folder,
      path: folder,
      added: gained.map(lastOf),
      siblings: [...(there[of].get(folder) ?? [])],
    });
    return [list('files', files), list('folders', folders)];
  });
}

/** The names of the files and of the folders in each folder. */
function whatIsIn(paths) {
  const [files, folders] = [new Map(), new Map()];
  const add = (to, path) => {
    const folder = folderOf(path);
    if (!to.has(folder)) to.set(folder, new Set());
    to.get(folder).add(lastOf(path));
  };
  for (const path of paths) {
    add(files, path);
    for (let at = folderOf(path); at !== ''; at = folderOf(at)) add(folders, at);
  }
  return { files, folders };
}

/** The new file itself, or the highest folder over it that is new too. */
function highestNew(path, isThere) {
  let at = path;
  while (folderOf(at) !== '' && !isThere(folderOf(at))) at = folderOf(at);
  return at;
}

const isController = (path) => /^apps\/api\/src\/.*controller\.ts$/.test(path);

/** `['sessions', 'share']` for `@Get(':id/share')` in `@Controller('sessions')`; a route that names no more than its resource is left out. */
function routesIn(text) {
  const [, base] = /@Controller\((?:\{\s*path:\s*)?'([^']*)'/.exec(text ?? '') ?? [];
  if (base === undefined) return [];
  return [...text.matchAll(/@(?:Get|Post|Put|Patch|Delete|Sse)\((?:'([^']*)')?/g)]
    .map(([, below = '']) => `${base}/${below}`.split('/'))
    .map((parts) => parts.filter((part) => part !== '' && !part.startsWith(':')))
    .filter((parts) => parts.length > 1);
}

/** What each route the change adds ends in, beside what the others of its resource do. */
function routesGained(tree, touched) {
  const changed = new Set(touched.filter(isController));
  if (changed.size === 0) return [];
  const others = tree
    .list('apps/api/src/')
    .filter((path) => isController(path) && !changed.has(path));
  const now = [...changed].flatMap((path) => routesIn(tree.read(path)));
  const before = [
    ...others.flatMap((path) => routesIn(tree.read(path))),
    ...[...changed].flatMap((path) => routesIn(tree.before(path))),
  ];
  return [...Map.groupBy(now, ([resource]) => resource)].map(([resource, routes]) => {
    const beside = before.filter(([other]) => other === resource);
    const siblings = new Set(beside.map((parts) => parts.at(-1)));
    const ends = new Set(routes.map((parts) => parts.at(-1)));
    return {
      of: 'routes',
      name: resource,
      path: resource,
      added: [...ends].filter((end) => !siblings.has(end)),
      siblings: [...siblings],
    };
  });
}
