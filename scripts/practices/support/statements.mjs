/**
 * What a call says to the database, whether it is SQL, a finder or a query
 * builder: its words, and the entity it is about. The names a file declares are
 * read in place, so a statement written in two steps says the same as in one.
 */
import ts from 'typescript';

const ADDS = /^(push|where|andWhere)$/;
const CLASS_NAME = /^[A-Z]\w*[a-z]\w*$/;
const SQL_WRITES =
  /\b(?:INSERT\s+INTO\s+"?(\w*)|DELETE\s+FROM\s+"?(\w*)|UPDATE\s+"?(\w+)"?(?:\s+AS)?(?:\s+"?\w+"?)?\s+SET\b)/gi;

export const isFunction = (node) => ts.isMethodDeclaration(node) || ts.isFunctionDeclaration(node);
export const functionAround = (node) => ts.findAncestor(node.parent, isFunction);
export const calledName = ({ expression }) => (expression.name ?? expression).text;
const isDeclaration = (node) =>
  isFunction(node) ||
  ts.isVariableDeclaration(node) ||
  ts.isPropertyDeclaration(node) ||
  ts.isParameter(node);

/** `lock: { mode }`, `setLock(…)`, `pg_advisory_xact_lock(…)`, `this.lockBot(…)`, `FOR NO KEY UPDATE`. */
const LOCKS = /\b(lock|lock[A-Z]\w*|setLock|pg_advisory_xact_lock)[:(]|\bFOR (NO KEY )?UPDATE\b/;

/** Whether a method locks a row, or an owner, while it runs. */
export const takesLock = (method) => LOCKS.test(method.getText());

/** The tables that SQL inserts into, updates or deletes from; undefined for a name it works out. */
export const tablesWritten = (sql) =>
  [...sql.matchAll(SQL_WRITES)].map((match) => match.slice(1).find(Boolean));

/** The nodes under this one that pass, itself included, in order. */
export function nodesUnder(node, passes) {
  const found = [];
  (function walk(at) {
    if (passes(at)) found.push(at);
    ts.forEachChild(at, walk);
  })(node);
  return found;
}

/** The method calls of a file, `a.b(…)`. */
export const methodCallsIn = (source) =>
  nodesUnder(
    source,
    (node) => ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression),
  );

/** `a.b(…).c(…)` from its first call, `a.b(…)`. */
export function wholeChain(call) {
  const { parent } = call;
  if (!ts.isPropertyAccessExpression(parent) || !ts.isCallExpression(parent.parent)) return call;
  return wholeChain(parent.parent);
}

/**
 * What each name in a file stands for: where it is declared, and the calls that
 * add to it later (`where.push(…)`, `query.andWhere(…)`).
 */
export function namesIn(source) {
  const names = new Map();
  const add = (name, node) => {
    names.set(name, [...(names.get(name) ?? []), { node, within: functionAround(node) }]);
  };
  (function walk(node) {
    if (isDeclaration(node)) {
      const declared = node.name?.elements ?? [node];
      for (const { name } of declared) add(name?.getText(), node);
    }
    if (ts.isCallExpression(node) && ADDS.test(calledName(node))) {
      const { expression: receiver } = node.expression;
      if (receiver && ts.isIdentifier(receiver)) add(receiver.text, wholeChain(node));
    }
    ts.forEachChild(node, walk);
  })(source);
  return names;
}

/** What a name stands for where it is used: in its own function first, then in the file. */
export function meaningsOf(name, usedAt, names) {
  const around = functionAround(usedAt);
  const known = names.get(name) ?? [];
  const local = known.filter(({ within }) => within === around);
  const shared = known.filter(({ within }) => !within);
  return [...local, ...shared].map(({ node }) => node);
}

/** An expression, and what the names in it were declared as: `isFull`, and `rows.length >= max`. */
export function spelledOut(node, names) {
  const declared = nodesUnder(node, ts.isIdentifier).flatMap(({ text }) =>
    meaningsOf(text, node, names),
  );
  return [node, ...declared.map(({ initializer }) => initializer).filter(Boolean)];
}

/** Whether an identifier reads a name of this file: `ids`, `{ ids }`, `this.ids`; not a key, nor `other.ids`. */
function readsName(node) {
  if (!ts.isIdentifier(node) || node.parent.propertyName === node) return false;
  if (node.parent.name !== node || ts.isShorthandPropertyAssignment(node.parent)) return true;
  return node.parent.expression?.kind === ts.SyntaxKind.ThisKeyword;
}

/**
 * The text a node ends up saying. `standsFor(node)` gives the words of a node
 * that is no text, or null to read what is inside it.
 */
export function wordsOf(node, names, standsFor = () => null, seen = new Set()) {
  if (seen.has(node) || ts.isTypeNode(node)) return '';
  seen.add(node);
  const words = standsFor(node);
  if (words) return words;
  if (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node)) return node.text;
  const parts = readsName(node) ? meaningsOf(node.text, node, names) : [];
  ts.forEachChild(node, (child) => void parts.push(child));
  return parts.map((part) => wordsOf(part, names, standsFor, seen)).join(' ');
}

/** The entity of a name typed `Repository<X>`, or made by `getRepository(X)`. */
function entityHeld({ type, initializer }) {
  const declared = type ?? initializer;
  return declared
    ?.getText()
    .match(/^Repository<(\w+)|getRepository\((\w+)\)$/)
    ?.slice(1)
    .find(Boolean);
}

/** The entity a repository's, a manager's or a query builder's call is about. */
export function entityOf(call, names) {
  const argument = call.arguments[0]?.getText() ?? '';
  if (CLASS_NAME.test(argument)) return argument;
  const { expression: receiver } = call.expression;
  if (!receiver) return undefined;
  if (ts.isCallExpression(receiver)) return entityOf(receiver, names);
  // `this.unscopedQuery(…)` is the base class's, over the `repository` it was given.
  const isUnscoped = calledName(call) === 'unscopedQuery';
  const name = isUnscoped ? 'repository' : (receiver.name ?? receiver).text;
  const held = meaningsOf(name, call, names).map(entityHeld).find(Boolean);
  const chained = wholeChain(call).getText();
  return held ?? chained.match(/\.(?:from|into)\((\w+)/)?.[1];
}
