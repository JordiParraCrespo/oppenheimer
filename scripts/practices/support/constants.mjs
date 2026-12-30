/**
 * The constants our packages declare, for a practice that finds one typed again:
 * what each holds, who can import it, and whether the names around a value are
 * the constant's.
 */
import ts from 'typescript';
import { moduleOf } from '../../../packages/tsconfig/depcruise/api-modules.cjs';
import { isProduction } from './paths.mjs';
import { propertyOf } from './statements.mjs';

export const SHARED = 'packages/shared/';

const read = new WeakMap();

/** Every production file of our packages, as `{ path, text }`, read once for all the practices that ask. */
export function filesOf(tree) {
  if (!read.has(tree)) {
    const paths = [...tree.list('packages/'), ...tree.list('apps/')].filter(isProduction);
    const files = paths.map((path) => ({ path, text: tree.read(path) }));
    // A link is listed too, and has no text of its own.
    read.set(
      tree,
      files.filter(({ text }) => text !== null),
    );
  }
  return read.get(tree);
}

/** `export const NAME = …;` at the top of a file. Parsing every file for these would take seconds. */
const CONSTANT = /^(export )?const (\w+) = ([\d([{][\s\S]*?);$/gm;

/** Each constant that holds a number, a list or an object, its `value` as it is written. */
export const constantsOf = (tree) =>
  filesOf(tree).flatMap(({ path, text }) =>
    [...text.matchAll(CONSTANT)].map(([, exported, name, value]) => ({
      name,
      value,
      path,
      isExported: exported !== undefined,
    })),
  );

export const packageOf = (path) =>
  path.match(/^(apps|packages(\/backend|\/frontend(\/design-system)?)?)\/[^/]+\//)?.[0] ?? '';

/** Where a file's own constants live: its API module, or its package. */
export const homeOf = (path) => moduleOf(path) ?? packageOf(path);

/** Shared's own `package.json` has the name too, so its files count. */
const canImportShared = (tree, path) =>
  Boolean(tree.read(`${packageOf(path)}package.json`)?.includes('"@oppenheimer/shared"'));

/** Whether a file can import a constant: from its own module or package, or from shared where it depends on it. */
export const canImport = (tree, path, constant) =>
  homeOf(constant.path) === homeOf(path) ||
  (constant.path.startsWith(SHARED) && canImportShared(tree, path));

/** Whether there is a place both files can import from: the package they are in, or shared. */
export const canShare = (tree, path, other) =>
  packageOf(path) === packageOf(other) ||
  (canImportShared(tree, path) && canImportShared(tree, other));

const singular = (word) =>
  word
    .replace(/(us|ss|x|ch|sh)es$/, '$1')
    .replace(/ies$/, 'y')
    .replace(/(?<![us])s$/, '');

/** `BOT_TURN_STATUSES`, `botTurnStatus` and `bot-turn.status` are all bot, turn, state. */
export function wordsIn(name) {
  const words = name.replace(/([a-z\d])([A-Z])/g, '$1 $2').match(/[A-Za-z\d]+/g) ?? [];
  return words.map((word) => singular(word.toLowerCase()).replace(/^status$/, 'state'));
}

/**
 * The names a value is written under, closest first: its property, then the type
 * or function around, up to the first node that `isOutside`.
 */
export function namesAround(node, isOutside = () => false) {
  const names = [];
  for (let at = node; at && !isOutside(at); at = at.parent) {
    if (at.name && !ts.isPropertyAccessExpression(at)) names.push(at.name.getText());
    if (!ts.isObjectLiteralExpression(at)) continue;
    // `@ApiQuery({ name: 'scope', enum: […] })`
    const name = propertyOf(at, 'name');
    if (name?.initializer && ts.isStringLiteralLike(name.initializer)) {
      names.push(name.initializer.text);
    }
  }
  return names;
}
