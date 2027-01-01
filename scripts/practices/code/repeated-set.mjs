/**
 * A closed set of values is written once, as the `as const` catalog everything
 * else derives from. This finds the copies of a catalog the file could import,
 * and a set that two files type and no catalog holds.
 *
 * Equal members are not enough: `'read' | 'write'` is a scope's level here and a
 * kind of upstream call there. It is the same set when it is long, when a member
 * is in no other catalog, or when the words around the copy are the catalog's. A
 * part of a catalog is a choice, not a copy, and so is an array in another order.
 */
import ts from 'typescript';
import {
  keyOf,
  listsInCheck,
  originalOf,
  readCatalogs,
  wholeInside,
} from '../support/catalogs.mjs';
import { canShare, filesOf, homeOf, packageOf } from '../support/constants.mjs';
import { isProduction } from '../support/paths.mjs';
import { withoutComments } from '../support/text.mjs';
import { isNullish } from '../support/types.mjs';

/** Types that take a union to pick from another type, where the compiler holds each member. */
const PICKS_BY_UNION = new Set(['Pick', 'Omit', 'Extract', 'Exclude']);

/** `'a' | 'b' | 'c'` where a type begins, and the type that takes it: the `Pick` of `Pick<Row, 'id' | 'name'>`. */
const UNION =
  /(?:(\w+)<[^<>]*)?(?:[=:<(,[?]|=>)\s*\|?\s*('[^'\n]*'(?:\s*\|\s*'[^'\n]*')+)(?!\s*\|)/g;

/** Two files may both say `'open' | 'closed'`, each of its own thing. */
const LEAST_IN_NO_CATALOG = 3;

/** The files that type each union, by its members. */
function filesByUnion(tree) {
  const unions = filesOf(tree).flatMap(({ path, text }) =>
    [...withoutComments(text).matchAll(UNION)]
      .filter(([, taker]) => !PICKS_BY_UNION.has(taker))
      .map(([, , union]) => ({
        path,
        key: keyOf([...union.matchAll(/'([^']*)'/g)].map(([, m]) => m)),
      })),
  );
  return Map.groupBy(unions, ({ key }) => key);
}

/** Reports `members` when they are a catalog's that this file could import instead. */
function compare(file, node, members, options) {
  const original = originalOf(file.facts, { path: file.path, node, members, ...options });
  if (original) file.hit(node, `${original.name} (${original.path}) typed again`);
  return Boolean(original);
}

/**
 * Reports a CHECK that types a whole catalog and a value beside it, `[...BOT_PROVIDERS, 'off']`: the
 * next provider is refused by the database. In a type or an array, such a list is a set of its own.
 */
function compareToPart(file, node, members) {
  const part = wholeInside(file.facts, file.path, members);
  if (part) file.hit(node, `${part.name} (${part.path}) typed again, and more beside it`);
}

/** Reports a set that no catalog holds and another file types too, with the nearest such file. */
function compareToUnions(file, node, members) {
  const { tree, byKey, unions } = file.facts;
  const key = keyOf(members);
  if (members.length < LEAST_IN_NO_CATALOG || byKey.has(key)) return;
  const others = (unions.get(key) ?? [])
    .map(({ path }) => path)
    .filter((path) => path !== file.path && canShare(tree, file.path, path));
  const nearest = others.find((path) => homeOf(path) === homeOf(file.path)) ?? others[0];
  if (nearest) file.hit(node, `the set of ${nearest} typed again, and no catalog holds it`);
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
    'as in apps/api/src/pull-requests/database/ci-finding.orm-entity.ts: the schema spec then says ' +
    'which migration a new value needs. Where no catalog holds the ' +
    'set yet, name it once, with its owner: an `as const` catalog, or a type that the port exports ' +
    'and its adapter and fake use.',
  excusable: true,
  // A script outside the workspaces has no dependency to import a catalog through.
  reads: (path) => isProduction(path) && packageOf(path) !== '',
  prepare: (tree) => ({ ...readCatalogs(tree), unions: filesByUnion(tree) }),
  on: {
    UnionType(node, file) {
      const members = isPicked(node) ? null : stringsOf(node);
      if (members && !compare(file, node, members)) compareToUnions(file, node, members);
      for (const { name, members } of tagsOf(node)) compare(file, node, members, { names: [name] });
    },
    ArrayLiteralExpression(node, file) {
      if (node.elements.length < 2 || !node.elements.every(ts.isStringLiteralLike)) return;
      const members = node.elements.map(({ text }) => text);
      const isList = isEnumList(node);
      const isCopy = compare(file, node, members, { isCatalog: isCatalog(node), inOrder: !isList });
      if (isList && !isCopy) compareToUnions(file, node, members);
    },
    Decorator(node, file) {
      for (const { column, members } of listsInCheck(node)) {
        const isCopy = compare(file, node, members, { names: [column] });
        if (!isCopy) compareToPart(file, node, members);
      }
    },
  },
};
