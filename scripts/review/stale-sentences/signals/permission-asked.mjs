/**
 * The description of each permission that a route of the change asks for: it
 * lists what the permission lets a token do, and the route is one thing more, or
 * one less.
 */
import ts from 'typescript';
import { parse } from '../../../checks/repo/practices.mjs';
import { isApi } from '../../../practices/support/paths.mjs';
import { propertyOf } from '../../../practices/support/statements.mjs';

const CATALOG = 'packages/shared/src/scopes/catalog.ts';

export default function permissionsAsked({ tree, touched, sentences }) {
  const asked = new Set(
    touched.filter(isApi).flatMap((path) => scopesIn(tree.read(path) ?? tree.before(path) ?? '')),
  );
  const catalog = tree.read(CATALOG);
  if (asked.size === 0 || catalog === null) return [];
  const scopeAt = scopesByLine(catalog);
  return sentences
    .filter(({ path, line }) => path === CATALOG && asked.has(scopeAt.get(line)))
    .map((sentence) => ({
      sentence,
      strength: 1,
      why: `a route of the change asks for ${scopeAt.get(sentence.line)}`,
    }));
}

const scopesIn = (text) =>
  [...text.matchAll(/@RequireScopes\(([^)]*)\)/g)].flatMap(([, scopes]) =>
    [...scopes.matchAll(/'([^']+)'/g)].map(([, scope]) => scope),
  );

/** The scope each line of the catalog is about: `{ scope: 'hosts:read', description: '…' }`. */
function scopesByLine(text) {
  const source = parse(CATALOG, text);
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
