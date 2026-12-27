/**
 * The closed sets our packages declare, each an exported `as const` list of strings, and which of
 * them a list typed by hand is a copy of.
 */
import { canImport, constantsOf, homeOf, namesAround, wordsIn } from './constants.mjs';

/** Four equal values in the same order are never two sets that happen to look alike. */
const LONG = 4;

const COMMENT = /\/\/.*|\/\*[\s\S]*?\*\//g;
export const withoutComments = (text) => text.replace(COMMENT, '');

const CATALOG = /^\[([^\]]*)\] as const/;

export const keyOf = (members) => [...new Set(members)].sort().join('|');

/** A catalog's strings, a spread of another followed by name; null when it holds anything else. */
function membersOf(value, values) {
  const list = withoutComments(value ?? '').match(CATALOG)?.[1] ?? '?';
  const items = list.split(',').map((item) => item.trim());
  const members = items.filter(Boolean).map((item) => {
    if (item.startsWith('...')) return membersOf(values.get(item.slice(3)), values);
    return item.match(/^'(.*)'$/)?.slice(1) ?? null;
  });
  return members.includes(null) ? null : members.flat();
}

/** Every catalog of the tree by its members, and how many catalogs each member is in. */
export function readCatalogs(tree) {
  const exported = constantsOf(tree).filter((constant) => constant.isExported);
  const values = new Map(exported.map(({ name, value }) => [name, value]));
  const catalogs = exported
    .map(({ name, path, value }) => ({ name, path, members: membersOf(value, values) }))
    .filter(({ members }) => new Set(members).size > 1);
  const catalogsWith = new Map();
  for (const member of catalogs.flatMap(({ members }) => members)) {
    catalogsWith.set(member, (catalogsWith.get(member) ?? 0) + 1);
  }
  return {
    tree,
    catalogs,
    byKey: Map.groupBy(catalogs, ({ members }) => keyOf(members)),
    catalogsWith,
  };
}

/**
 * How many of a catalog's words are around a copy, and whether they make it the
 * same set: its first word, the owner's, half of them all, and one in a name.
 */
function likeness({ name }, names, path) {
  const words = wordsIn(name);
  const inNames = new Set(names.flatMap(wordsIn));
  const inPath = new Set(wordsIn(path.split('/src/').pop()));
  const known = words.filter((word) => inNames.has(word) || inPath.has(word));
  const isAlike =
    known.includes(words[0]) &&
    known.length * 2 >= words.length &&
    known.some((word) => inNames.has(word));
  return { isAlike, known: known.length };
}

/** The catalog that `members`, typed at `node`, are a copy of, where the file can import it. */
export function originalOf(
  { tree, byKey, catalogsWith },
  { path, node, members, names = [], isCatalog = false, inOrder = false },
) {
  const around = [...names, ...namesAround(node)];
  const isDistinct = members.some((member) => catalogsWith.get(member) === 1);
  const isSame = (catalog) =>
    members.length >= LONG && catalog.members.join('|') === members.join('|');
  const [original] = (byKey.get(keyOf(members)) ?? [])
    .filter((catalog) => canImport(tree, path, catalog))
    // One catalog beside another in the same place is a vocabulary of its own.
    .filter((catalog) => !isCatalog || homeOf(catalog.path) !== homeOf(path))
    .filter((catalog) => !inOrder || catalog.members.join('|') === members.join('|'))
    .map((catalog) => ({ ...catalog, ...likeness(catalog, around, path) }))
    .filter((catalog) => catalog.isAlike || isDistinct || isSame(catalog))
    .sort((a, b) => b.known - a.known);
  return original;
}

/** The catalog that stands whole and in its order among more values: `[...BOT_PROVIDERS, 'off']`. */
export const wholeInside = ({ tree, catalogs }, path, members) =>
  catalogs.find(
    (catalog) =>
      catalog.members.length >= LONG &&
      members.filter((member) => catalog.members.includes(member)).join('|') ===
        catalog.members.join('|') &&
      canImport(tree, path, catalog),
  );

/** The lists that an entity's `@Check` types, each with its column: `"status" IN ('open', 'closed')`. */
export function listsInCheck(decorator) {
  if (decorator.expression.expression?.getText() !== 'Check') return [];
  const lists = decorator.getText().matchAll(/"?(\w+)"? IN \(([^)]*)\)/g);
  return [...lists].map(([, column, list]) => ({
    column,
    members: [...list.matchAll(/'([^']*)'/g)].map(([, member]) => member),
  }));
}
