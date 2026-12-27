/**
 * A closed set of values is written once, as the `as const` catalog everything
 * else derives from. This finds the copies of a catalog the file could import.
 *
 * Equal members are not enough: `'read' | 'write'` is a scope's level here and a
 * kind of upstream call there. It is the same set when a member is in no other
 * catalog, or when the words around the copy are the catalog's. A part of a
 * catalog is a choice, not a copy, and so is an array in another order.
 */
import ts from 'typescript';
import {
  canImport,
  constantsOf,
  homeOf,
  namesAround,
  packageOf,
  wordsIn,
} from './support/constants.mjs';
import { isProduction } from './support/paths.mjs';
import { isNullish } from './support/types.mjs';

/** Types that take a union to pick from another type, where the compiler holds each member. */
const PICKS_BY_UNION = new Set(['Pick', 'Omit', 'Extract', 'Exclude']);

const CATALOG = /^\[([^\]]*)\] as const/;
const COMMENT = /\/\/.*|\/\*[\s\S]*?\*\//g;

const keyOf = (members) => [...new Set(members)].sort().join('|');

/** A catalog's strings, a spread of another followed by name; null when it holds anything else. */
function membersOf(value, values) {
  const list = value?.replace(COMMENT, '').match(CATALOG)?.[1] ?? '?';
  const items = list.split(',').map((item) => item.trim());
  const members = items.filter(Boolean).map((item) => {
    if (item.startsWith('...')) return membersOf(values.get(item.slice(3)), values);
    return item.match(/^'(.*)'$/)?.slice(1) ?? null;
  });
  return members.includes(null) ? null : members.flat();
}

/** Every catalog of the tree by its members, and how many catalogs each member is in. */
function readCatalogs(tree) {
  const exported = constantsOf(tree).filter((constant) => constant.isExported);
  const values = new Map(exported.map(({ name, value }) => [name, value]));
  const catalogs = exported
    .map(({ name, path, value }) => ({ name, path, members: membersOf(value, values) }))
    .filter(({ members }) => new Set(members).size > 1);
  const catalogsWith = new Map();
  for (const member of catalogs.flatMap(({ members }) => members)) {
    catalogsWith.set(member, (catalogsWith.get(member) ?? 0) + 1);
  }
  return { tree, byKey: Map.groupBy(catalogs, ({ members }) => keyOf(members)), catalogsWith };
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

/** Reports `members` when they are a catalog's that this file could import instead. */
function compare(file, node, members, { names = [], isCatalog = false, inOrder = false } = {}) {
  const { tree, byKey, catalogsWith } = file.facts;
  const around = [...names, ...namesAround(node)];
  const isDistinct = members.some((member) => catalogsWith.get(member) === 1);
  const [original] = (byKey.get(keyOf(members)) ?? [])
    .filter((catalog) => canImport(tree, file.path, catalog))
    // One catalog beside another in the same place is a vocabulary of its own.
    .filter((catalog) => !isCatalog || homeOf(catalog.path) !== homeOf(file.path))
    .filter((catalog) => !inOrder || catalog.members.join('|') === members.join('|'))
    .map((catalog) => ({ ...catalog, ...likeness(catalog, around, file.path) }))
    .filter(({ isAlike }) => isAlike || isDistinct)
    .sort((a, b) => b.known - a.known);
  if (original) file.hit(node, `${original.name} (${original.path}) typed again`);
}

/** The strings a type is one of, `null` and `undefined` aside; null when it is anything else. */
function stringsOf(type) {
  const types = (ts.isUnionTypeNode(type) ? [...type.types] : [type]).filter((t) => !isNullish(t));
  const isStrings = types.every((t) => ts.isLiteralTypeNode(t) && ts.isStringLiteral(t.literal));
  return isStrings ? types.map((t) => t.literal.text) : null;
}

/**
 * The tags of `{ state: 'new' | 'ok' } | { state: 'failing'; since: Date }`, by
 * property. With one tag to a shape there is no shorter way to write it, so only
 * a union with several tags on one shape counts.
 */
function tagsOf({ types }) {
  if (!types.every(ts.isTypeLiteralNode)) return [];
  const tags = types
    .flatMap(({ members }) => members)
    .map(({ name, type }) => ({ name: name?.getText(), strings: type ? stringsOf(type) : null }))
    .filter(({ strings }) => strings !== null);
  return [...Map.groupBy(tags, ({ name }) => name)]
    .filter(
      ([, sets]) => sets.length === types.length && sets.some((set) => set.strings.length > 1),
    )
    .map(([name, sets]) => ({ name, members: sets.flatMap(({ strings }) => strings) }));
}

function isPicked({ parent }) {
  if (ts.isIndexedAccessTypeNode(parent)) return true;
  return ts.isTypeReferenceNode(parent) && PICKS_BY_UNION.has(parent.typeName.getText());
}

/** Whether an array only lists what is allowed: `z.enum([…])`, or `enum: […]` in a decorator. */
function isEnumList({ parent }) {
  if (ts.isCallExpression(parent)) return /enum$/i.test(parent.expression.getText());
  return ts.isPropertyAssignment(parent) && parent.name.getText() === 'enum';
}

/** Whether an array is a catalog itself, `export const NAME = […] as const`. */
function isCatalog(array) {
  const statement = ts.findAncestor(array, ts.isVariableStatement);
  return ts.isAsExpression(array.parent) && /^export /.test(statement?.getText());
}

export default {
  rule: '.agents/rules/readable-code.md#Closed sets',
  fix:
    'Import the catalog named on the line: `z.enum(TASK_STATUSES)`, `enum: TASK_STATUSES`, its type ' +
    "`TaskStatus`, or `Exclude<TaskStatus, 'done'>` for a part of it. A CHECK is built from it too, " +
    'as in apps/api/src/pull-requests/database/ci-finding.orm-entity.ts.',
  excusable: true,
  // A script outside the workspaces has no dependency to import a catalog through.
  reads: (path) => isProduction(path) && packageOf(path) !== '',
  prepare: readCatalogs,
  on: {
    UnionType(node, file) {
      const members = isPicked(node) ? null : stringsOf(node);
      if (members) compare(file, node, members);
      for (const { name, members } of tagsOf(node)) compare(file, node, members, { names: [name] });
    },
    ArrayLiteralExpression(node, file) {
      if (node.elements.length < 2 || !node.elements.every(ts.isStringLiteralLike)) return;
      const members = node.elements.map(({ text }) => text);
      compare(file, node, members, { isCatalog: isCatalog(node), inOrder: !isEnumList(node) });
    },
    Decorator(node, file) {
      if (node.expression.expression?.getText() !== 'Check') return;
      for (const [, column, list] of node.getText().matchAll(/"?(\w+)"? IN \(([^)]*)\)/g)) {
        const members = [...list.matchAll(/'([^']*)'/g)].map(([, member]) => member);
        compare(file, node, members, { names: [column] });
      }
    },
  },
};
