/**
 * The lists of names a file keeps: the fields of a type, the values of a set, the
 * short messages under one key of the copy.
 */
import ts from 'typescript';
import { parse } from '../../checks/repo/practices.mjs';
import { isCopy, messagesIn } from '../../practices/support/messages.mjs';
import { isSource } from '../../practices/support/paths.mjs';
import { propertyOf } from '../../practices/support/statements.mjs';

/**
 * Each list as `{ of, name, members }`, the `fields` of `HostEntity`, by a key
 * that finds the same one in an older version of the file.
 */
export function listsIn(path, text) {
  if (isSource(path)) return listsInSource(parse(path, text));
  if (path.endsWith('.go')) return structsIn(text);
  if (isCopy(path)) return messageGroupsIn(path, text);
  return new Map();
}

function addTo(lists, of, name, members) {
  if (members.length === 0) return;
  const key = `${of} of ${name}`;
  if (!lists.has(key)) lists.set(key, { of, name, members: new Set() });
  for (const member of members) lists.get(key).members.add(member);
}

/** Types, classes, enums, unions of words, and the objects and arrays that a name is given. */
function listsInSource(source) {
  const lists = new Map();
  const visit = (node, above) => {
    if (ts.isDecorator(node)) return;
    const own = node.name && nameText(node.name);
    const called = own ? [...above, own] : above;
    const of = isSetOfValues(node) ? 'values' : 'fields';
    if (called.length > 0) addTo(lists, of, called.join('.'), membersOf(node).filter(Boolean));
    if (!ts.isFunctionLike(node)) {
      ts.forEachChild(node, (child) => visit(child, called));
      return;
    }
    // What a function takes is a list; what it does inside lists nothing for anyone else.
    for (const { type } of node.parameters) if (type) visit(type, called);
  };
  visit(source, []);
  return lists;
}

const nameText = (name) =>
  ts.isIdentifier(name) || ts.isStringLiteralLike(name) ? name.text : undefined;

const isSetOfValues = (node) =>
  ts.isArrayLiteralExpression(node) || ts.isUnionTypeNode(node) || ts.isEnumDeclaration(node);

const IS_FIELD = new Set([
  ts.SyntaxKind.PropertySignature,
  ts.SyntaxKind.PropertyDeclaration,
  ts.SyntaxKind.PropertyAssignment,
  ts.SyntaxKind.ShorthandPropertyAssignment,
  ts.SyntaxKind.GetAccessor,
  ts.SyntaxKind.EnumMember,
]);

function membersOf(node) {
  if (ts.isArrayLiteralExpression(node)) return node.elements.map(entryName);
  if (ts.isUnionTypeNode(node)) {
    return node.types.map((type) => ts.isLiteralTypeNode(type) && entryName(type.literal));
  }
  const members = ts.isObjectLiteralExpression(node) ? node.properties : (node.members ?? []);
  return members.filter(({ kind }) => IS_FIELD.has(kind)).map(({ name }) => nameText(name));
}

/** What an entry of an array goes by, in the order it is looked for. */
const NAMED_BY = ['name', 'id', 'key', 'scope', 'path'];

/** `'running'`, `{ name: 'list_hosts' }` and `defineTool({ name: 'list_hosts' })` are each a name in a list. */
function entryName(entry) {
  if (ts.isStringLiteralLike(entry)) return entry.text;
  const [argument] = ts.isCallExpression(entry) ? entry.arguments : [];
  if (argument) return entryName(argument);
  if (!ts.isObjectLiteralExpression(entry)) return undefined;
  const values = NAMED_BY.map((key) => propertyOf(entry, key)?.initializer);
  return values.find((value) => value && ts.isStringLiteralLike(value))?.text;
}

/** The fields of each Go struct. */
function structsIn(text) {
  const lists = new Map();
  for (const [, name, body] of text.matchAll(/^type (\w+) struct \{\n([\s\S]*?)^\}/gm)) {
    const fields = [...body.matchAll(/^\t(\w+)\s+\S/gm)].map(([, field]) => field);
    addTo(lists, 'fields', name, fields);
  }
  return lists;
}

/** Longer than this, a message is a sentence and not a name. */
const MOST_WORDS_OF_A_NAME = 3;

/** The short messages under one key, by what they say: `Running`, `Idle`, `Offline`. */
function messageGroupsIn(path, text) {
  const lists = new Map();
  for (const message of messagesIn({ path, text })) {
    const isName = message.text.split(' ').length <= MOST_WORDS_OF_A_NAME;
    const group = message.key.split('.').slice(0, -1).join('.');
    if (isName) addTo(lists, 'messages', group, [message.text]);
  }
  return lists;
}
