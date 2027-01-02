/**
 * What only a spec reads is kept alive by that spec, and knip does not look inside a class. Any
 * `.name` counts as a read, whatever it is read of: better to miss a member than to be wrong.
 */
import ts from 'typescript';
import { filesOf } from '../support/constants.mjs';
import { isProduction } from '../support/paths.mjs';
import { nodesUnder } from '../support/statements.mjs';

/** The classes that only our own code calls. Nest calls a controller, and a library its adapter. */
const OWNERS = [
  /^apps\/api\/src\/.*\/domain\/.*\.(entity|value-object)\.ts$/,
  /^packages\/frontend\/(consumer|core)\/src\/.*\.(entity|value-object|service|repository)\.ts$/,
];

/** Called by its own class, or by the one it extends. */
const NOT_PUBLIC = [
  ts.SyntaxKind.PrivateKeyword,
  ts.SyntaxKind.ProtectedKeyword,
  ts.SyntaxKind.OverrideKeyword,
];

/** `JSON.stringify` calls `toJSON`, and no code names it. */
const isPublicMember = (node) =>
  (ts.isGetAccessor(node) || ts.isMethodDeclaration(node)) &&
  ts.isIdentifier(node.name) &&
  node.name.text !== 'toJSON' &&
  !node.modifiers?.some(({ kind }) => NOT_PUBLIC.includes(kind));

/** `const { isOnline } = host`, `sortBy(hosts, 'isOnline')`. */
const readsWithoutADot = (name) => (node) =>
  (ts.isBindingElement(node) && (node.propertyName ?? node.name).getText() === name) ||
  (ts.isStringLiteralLike(node) && node.text === name);

export default {
  rule: '.agents/rules/frontend-architecture.md#Nothing is kept for later',
  fix: 'Delete it with the cases that read it, or have the screen or the handler that needs the answer ask for it here. Copy `packages/frontend/consumer/src/modules/telegram/telegram-account.entity.ts`: its spec asks what Settings asks.',
  reads: (path) => OWNERS.some((files) => files.test(path)) && isProduction(path),
  prepare(tree, { parse }) {
    const files = filesOf(tree);
    const readWithADot = new Set();
    for (const { text } of files) {
      for (const [, name] of text.matchAll(/\.(\w+)/g)) readWithADot.add(name);
    }
    const isTakenOut = (name) =>
      files
        .filter(({ text }) => text.includes(name))
        .some(({ path, text }) => nodesUnder(parse(path, text), readsWithoutADot(name)).length > 0);
    return { isRead: (name) => readWithADot.has(name) || isTakenOut(name) };
  },
  file(file) {
    const classes = file.source.statements.filter(ts.isClassDeclaration);
    for (const { name } of classes.flatMap(({ members }) => members.filter(isPublicMember))) {
      if (!file.facts.isRead(name.text))
        file.hit(name, `no production code reads \`${name.text}\``);
    }
  },
};
