/**
 * The description of each permission that a route of the change asks for: it
 * lists what the permission lets a token do, and the route is one thing more, or
 * one less.
 */
import ts from 'typescript';
import { parse } from '../../../checks/repo/practices.mjs';
import { isApi } from '../../../practices/support/paths.mjs';
import { propertyOf } from '../../../practices/support/statements.mjs';

/** Where each module's permissions are, `hosts.scopes.ts`. */
const CATALOG = 'packages/shared/src/scopes/';

export default function permissionsAsked({ tree, touched, sentences }) {
  const asked = new Set(
    touched.filter(isApi).flatMap((path) => scopesIn(tree.read(path) ?? tree.before(path) ?? '')),
  );
  if (asked.size === 0) return [];
  const scopesOf = new Map(
    tree
      .list(CATALOG)
      .filter((path) => path.endsWith('.scopes.ts'))
      .map((path) => [path, scopesByLine(path, tree.read(path))]),
  );
  const scopeOf = ({ path, line }) => scopesOf.get(path)?.get(line);
  return sentences
    .filter((sentence) => asked.has(scopeOf(sentence)))
    .map((sentence) => ({
      sentence,
      strength: 1,
      why: `a route of the change asks for ${scopeOf(sentence)}`,
    }));
}

const scopesIn = (text) =>
  [...text.matchAll(/@RequireScopes\(([^)]*)\)/g)].flatMap(([, scopes]) =>
    [...scopes.matchAll(/'([^']+)'/g)].map(([, scope]) => scope),
  );

/** The scope each line of a catalog's file is about: `{ scope: 'hosts:read', description: '…' }`. */
function scopesByLine(path, text) {
  const source = parse(path, text);
  const lineOf = (position) => source.getLineAndCharacterOfPosition(position).line + 1;
  const scopes = new Map();
  const visit = (node) => {
    ts.forEachChild(node, visit);
    if (!ts.isObjectLiteralExpression(node)) return;
    const scope = propertyOf(node, 'scope')?.initializer;
    if (!scope || !ts.isStringLiteralLike(scope)) return;
    const last = lineOf(node.end);
    for (let line = lineOf(node.getStart()); line <= last; line += 1) scopes.set(line, scope.text);
  };
  visit(source);
  return scopes;
}
