/**
 * A limit has one exported name, and whatever holds it or states it takes the
 * number from there. This finds the number typed again: on a column or in its
 * CHECK, in a schema or a decorator, in a translation, or under a second name.
 * The sentences in code are read by `limit-in-text`.
 *
 * Equal numbers are not enough: 200 is many things. It is the same limit when
 * every word of the constant's name is around the number, one of them right at it.
 * A limit with no name yet is a hit where one field has it twice.
 */
import { basename } from 'node:path/posix';
import ts from 'typescript';
import {
  canImport,
  constantsOf,
  filesOf,
  namesAround,
  packageOf,
  SHARED,
  wordsIn,
} from '../support/constants.mjs';
import { isCopy, languageOf, messagesIn } from '../support/messages.mjs';
import { isProduction } from '../support/paths.mjs';
import { nodesUnder } from '../support/statements.mjs';

const CONSTANT = /^[A-Z][A-Z\d_]+$/;

/** What sets a bound: a property, `maxLength: 500`, or a method, `.max(500)`. */
const PROPERTY = /^(max|min)(Length|Items|imum)$/;
const METHOD = /^(max|min|length|lte|gte)$/;

/** What a name says of the number itself or of the code, and not of what is limited. */
const MEASURES = new Set(
  wordsIn(
    'max min maximum minimum limit most least char character length len byte size count number total ' +
      'per of the ms second minute hour day schema orm entity',
  ),
);

/** What a schema or a tool does with a field, which does not say whose field it is. */
const VERBS = new Set(wordsIn('create update add set list find get query body start send tool'));

/** A number in a text, `5 MB` included. `$3`, `1.5`, `v2` and `16:9` are something else. */
const STATED = /(?<![\w.,#:/$=-])(\d{1,3}(?:,\d{3})+|\d+)(?: ?([KMG])i?B\b)?(?![\w/:%]|[.,]\d)/g;
const BYTES = { K: 1024, M: 1024 ** 2, G: 1024 ** 3 };

/** How far from a number a text still speaks of it. */
const NEARBY_CHARS = 80;

/** What makes the number after it a limit, whatever the sentence is about. */
const LIMITING =
  /(at most|at least|up to|(more|larger|longer) than|over|limit is|from [\d.,]+ to) $/i;

const subjectOf = (name) => wordsIn(name).filter((word) => !MEASURES.has(word));

/** What `500`, `5_000` or `16 * 1024` comes to; null for anything else, and for 0 and 1, which are no choice. */
function numberIn(written = '') {
  const factors = written.replace(/[_()\s]/g, '').split('*');
  const number = factors.reduce((product, factor) => product * Number(factor), 1);
  return number > 1 ? number : null;
}

/** The limit a constant names, or each one that an object of them does, `TASK_LIMITS.title`. */
function limitsIn({ value, ...constant }) {
  const members = value.startsWith('{') ? [...value.matchAll(/(\w+): ([\d_*\s]+)/g)] : [];
  const named = members.map(([, member, number]) => [`${constant.name}.${member}`, number]);
  return [[constant.name, value], ...named]
    .map(([name, written]) => ({
      ...constant,
      name,
      number: numberIn(written),
      isFloor: /[_.]min(_|$)/i.test(name),
      subject: subjectOf(name),
    }))
    .filter(({ number }) => number !== null);
}

/** What sets a bound, what it sets it to, and the node its own names start at. */
function boundParts(node) {
  if (ts.isCallExpression(node)) {
    const { name } = node.expression;
    return METHOD.test(name?.text) ? [name.text, node.arguments[0], node] : [];
  }
  const name = node.name.text;
  // `Array.from({ length: 3 })` limits nothing.
  const isColumn = name === 'length' && ts.findAncestor(node, ts.isDecorator);
  return isColumn || PROPERTY.test(name) ? [name, node.initializer, node.parent] : [];
}

/** The bound a node sets in digits: `length: 500` or `.max(500)`. */
function boundOf(node) {
  const [setter, value, owner] = boundParts(node);
  const number = numberIn(value?.getText());
  if (number === null) return null;
  // The class around a schema says where it is used, not what it describes.
  const names = namesAround(owner, ts.isCallExpression(node) ? ts.isFunctionLike : undefined);
  const [label = ''] = names;
  const isFloor = /^(min|gte)/.test(setter);
  return { number, isFloor, label, field: subjectOf(label), words: names.flatMap(subjectOf) };
}

const isBoundSetter = (node) => ts.isPropertyAssignment(node) || ts.isCallExpression(node);
const keyOf = ({ field, number, isFloor }) => [...field, number, isFloor].join(' ');

/** Every limit with a name, and every bound in digits in shared or on a column. */
function readLimits(tree, { parse }) {
  const limits = constantsOf(tree)
    .filter(({ name }) => CONSTANT.test(name))
    .flatMap(limitsIn);
  const bounds = filesOf(tree)
    .filter(({ path }) => path.startsWith(SHARED) || path.endsWith('.orm-entity.ts'))
    .flatMap(({ path, text }) => {
      const source = parse(path, text);
      const lineOf = (node) => source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
      return nodesUnder(source, isBoundSetter)
        .map((node) => ({ ...boundOf(node), path, line: lineOf(node) }))
        .filter(({ number }) => number);
    });
  return {
    tree,
    byNumber: Map.groupBy(limits, ({ number }) => number),
    bounds: Map.groupBy(bounds, keyOf),
  };
}

/** Whether a file can take its number from a limit. A translation is given the ones that shared exports. */
function canTake(limit, { path, facts }) {
  if (limit.path === path) return true;
  if (!limit.isExported) return false;
  return isCopy(path) ? limit.path.startsWith(SHARED) : canImport(facts.tree, path, limit);
}

/** The limit of this size whose every word is around the number, and at least one right at it. */
function limitAbout(number, file, near, around = [], isSame = () => true) {
  const words = new Set([...near, ...around]);
  return (file.facts.byNumber.get(number) ?? [])
    .filter(({ subject }) => subject.some((word) => near.includes(word)))
    .filter(({ subject }) => subject.every((word) => words.has(word)))
    .filter((limit) => isSame(limit) && canTake(limit, file))
    .sort((a, b) => b.subject.length - a.subject.length)[0];
}

const sameAs = (written, { name, path }) => `${written} is ${name} (${path})`;

/** What a bound belongs to: `updateTaskSchema.title` in `task.schema.ts` is a task's. */
const ownersOf = ({ words, field, path }) =>
  [...words, ...subjectOf(basename(path, '.ts'))].filter(
    (word) => !field.includes(word) && !VERBS.has(word),
  );

/** Whether two bounds of one name and number are one field's: a name of several words, or one owner. */
const isSameField = (a, b) =>
  a.field.length > 1 || ownersOf(a).some((word) => ownersOf(b).includes(word));

/** Where the same field has the same bound with no name, one of the two in shared. */
const twinOf = (bound, bounds) =>
  (bounds.get(keyOf(bound)) ?? [])
    .filter(({ path }) => path.startsWith(SHARED) || bound.path.startsWith(SHARED))
    .filter(({ path, line }) => path !== bound.path || line !== bound.line)
    .find((other) => isSameField(bound, other));

function readBound(node, file) {
  const bound = boundOf(node);
  if (!bound || bound.field.length === 0) return;
  const { number, isFloor, label, field, words } = bound;
  const limit = limitAbout(number, file, field, words, (limit) => limit.isFloor === isFloor);
  if (limit) return void file.hit(node, sameAs(number, limit));
  const twin = twinOf({ ...bound, path: file.path, line: file.lineOf(node) }, file.facts.bounds);
  if (!twin) return;
  const where = `${twin.path}:${twin.line}`;
  file.hit(node, `${label}: ${number} is typed at ${where} too, and no constant holds it`);
}

/** A second constant of the same number, with no word in its name that the first does not have. */
function readConstant(node, file) {
  if (!CONSTANT.test(node.name.text)) return;
  const subject = subjectOf(node.name.text);
  const isSecond = (limit) =>
    limit.path !== file.path && subject.every((word) => limit.subject.includes(word));
  const number = numberIn(node.initializer?.getText());
  const limit = limitAbout(number, file, subject, wordsIn(basename(file.path)), isSecond);
  if (limit) file.hit(node, sameAs(number, limit));
}

/** Each number a text states, the words by it, and whether it is said to be a limit. */
const numbersIn = (text) =>
  [...text.matchAll(STATED)].map(({ 0: written, 1: digits, 2: bytes, index }) => {
    const before = text.slice(0, index);
    const after = text.slice(index + written.length);
    return {
      written,
      number: Number(digits.replaceAll(',', '')) * (BYTES[bytes] ?? 1),
      near: wordsIn(before.slice(-NEARBY_CHARS) + written + after.slice(0, NEARBY_CHARS)),
      isLimiting: Boolean(bytes) || LIMITING.test(before) || after.startsWith(' at most'),
    };
  });

function readCheck(node, file) {
  if (node.expression.expression?.getText() !== 'Check') return;
  const names = namesAround(node).flatMap(wordsIn);
  for (const { written, number, near } of numbersIn(node.getText())) {
    const limit = limitAbout(number, file, near, names);
    if (limit) file.hit(node, sameAs(written, limit));
  }
}

function readCopy(file) {
  if (!isCopy(file.path)) return;
  for (const { key, text, line } of messagesIn(file)) {
    for (const { written, number, near, isLimiting } of numbersIn(text)) {
      const limit = limitAbout(number, file, [...near, ...wordsIn(`${file.path} ${key}`)]);
      if (limit) file.hit(line, sameAs(written, limit));
      else if (isLimiting) file.hit(line, `${written} is spelled out`);
    }
  }
}

export default {
  rule: '.agents/rules/readable-code.md#Values',
  fix:
    'Take the number from the constant named on the line, as ' +
    'apps/api/src/artifacts/database/artifact.orm-entity.ts does for a column and its CHECK; a ' +
    'translation takes it as `{{max}}`. A limit that no constant holds gets one, exported from ' +
    'packages/shared beside its schema.',
  excusable: true,
  /** The constants' names are English, and the other languages have the same keys. */
  reads: (path) =>
    isCopy(path) ? languageOf(path) === 'en' : isProduction(path) && packageOf(path) !== '',
  prepare: readLimits,
  file: readCopy,
  on: {
    PropertyAssignment: readBound,
    CallExpression: readBound,
    VariableDeclaration: readConstant,
    Decorator: readCheck,
  },
};
