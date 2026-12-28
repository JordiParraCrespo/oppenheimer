/**
 * What a call says to the database, whether it is SQL, a finder or a query
 * builder: its words, and the entity it is about. The names a file declares are
 * read in place, so a statement written in two steps says the same as in one.
 */
import ts from 'typescript';
import { withoutComments } from './text.mjs';

const ADDS = /^(push|where|andWhere)$/;
const CLASS_NAME = /^[A-Z]\w*[a-z]\w*$/;
/** What is asked with a table's name in quotes: `manager.delete('bot', …)`, `createQueryBuilder().update('bot')`. */
const TAKES_TABLE = /\b(manager|dataSource|createQueryBuilder\(\))$/;
const SQL_WRITES =
  /\b(?:(?:INSERT|MERGE)\s+INTO\s+"?(\w*)|DELETE\s+FROM\s+"?(\w*)|TRUNCATE\s+(?:TABLE\s+)?"?(\w*)|UPDATE\s+"?(\w+)"?(?:\s+AS)?(?:\s+"?\w+"?)?\s+SET\b)/gi;

const TYPEORM_WRITES =
  /^(insert|update|upsert|save|delete|remove|softDelete|softRemove|restore|increment|decrement)$/;

export const isFunction = (node) => ts.isMethodDeclaration(node) || ts.isFunctionDeclaration(node);
/** What a file declares by name: a method, a function, or `const add = async (manager) => …` at its top. */
export const isOfFile = (node) =>
  isFunction(node) ||
  (ts.isVariableDeclaration(node) && ts.isSourceFile(node.parent.parent.parent));
export const functionAround = (node) => ts.findAncestor(node.parent, isFunction);
export const calledName = ({ expression }) => (expression.name ?? expression).text;
const isDeclaration = (node) =>
  isFunction(node) ||
  ts.isVariableDeclaration(node) ||
  ts.isPropertyDeclaration(node) ||
  ts.isParameter(node);

/** `lock: { mode }`, `setLock(…)`, `pg_advisory_xact_lock(…)`, `this.lockBot(…)`, `FOR NO KEY UPDATE`. */
const LOCKS = /\b(lock|lock[A-Z]\w*|setLock|pg_advisory_xact_lock)[:(]|\bFOR (NO KEY )?UPDATE\b/;
const locks = (node) => LOCKS.test(withoutComments(node.getText()));

/** Whether an expression is the manager of the transaction that it is in: `manager`, or `tx` where that one calls it so. */
export const isManager = (node) => ['manager', ...managersAround(node)].includes(node.getText());

/** `write(manager, row)`: the call works in the transaction that it is asked in. */
export const isHandedManager = ({ arguments: given }) => given.some(isManager);

/** Whether a node is in the work that a call is handed to run: `this.withRow(id, async (row, manager) => …)`. */
const isInWorkOf = ({ arguments: given }, node) =>
  given.some((work) => ts.isFunctionLike(work) && ts.findAncestor(node, (at) => at === work));

/**
 * Whether a method holds a lock when it comes to a node: that of a helper of its
 * file, taken by then in the same transaction or held around the work, or its own,
 * which counts wherever the method takes it, after the node too.
 */
export function takesLock(method, node) {
  if (locks(method)) return true;
  const asked = nodesUnder(method, ts.isCallExpression).filter(
    (call) => isInWorkOf(call, node) || (isHandedManager(call) && call.pos < node.end),
  );
  return asked.map(helperOf).some((helper) => helper && locks(helper));
}

/** The tables whose rows SQL adds, changes or takes out; undefined for a name it works out. */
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

/** What an object literal, or the attributes of an element, have under a name: `name: value`, `name`, `name={value}`. */
export const propertyOf = (object, name) =>
  object?.properties?.find((property) => property.name?.getText() === name);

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

/** Whether a call is the last of its chain, and so stands for all of it. */
export const isWholeChain = (node) => ts.isCallExpression(node) && wholeChain(node) === node;

/** `a.b(…).c(…)` as its calls in the order they run: `a.b(…)`, then the whole. */
export function callsOf(chain) {
  const { expression: receiver } = chain.expression;
  return receiver && ts.isCallExpression(receiver) ? [...callsOf(receiver), chain] : [chain];
}

/** The method of the same class a chain starts with: `this.remind(token)`. */
export function ownMethod(chain) {
  const [first] = callsOf(chain);
  if (first.expression.expression?.kind !== ts.SyntaxKind.ThisKeyword) return undefined;
  const owner = ts.findAncestor(chain, ts.isClassLike);
  return owner?.members.find((m) => m.body && m.name?.getText() === calledName(first));
}

/** What `this.rowsOf(…)` or `rowsOf(…)` runs, where its class or its file declares it. */
export function helperOf(call) {
  if (!ts.isIdentifier(call.expression)) return ownMethod(call);
  const isAsked = (node) => isOfFile(node) && node.name?.getText() === calledName(call);
  return nodesUnder(call.getSourceFile(), isAsked)[0];
}

/** The names that a declaration gives: `rows`, or `total` and `id` of `{ total, rows: [{ id }] }`. */
export function namesGiven(name) {
  if (name?.elements) return name.elements.flatMap((element) => namesGiven(element.name));
  return name ? [name.text ?? name.getText()] : [];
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
    if (isDeclaration(node)) for (const name of namesGiven(node.name)) add(name, node);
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

const OPENS_TRANSACTION = /^(transaction|serialized|writeWithEvents)$/;
/** `EntityManager`, and the name that a port gives it for its callers: `FlagTransaction`. */
export const MANAGER_TYPE = /^(EntityManager|\w+Transaction)$/;

/** The name a function knows its transaction's manager by: '' for a callback that takes none, undefined outside one. */
function managerOf({ parameters, parent }) {
  const handed = parameters.find(
    ({ name, type, questionToken, initializer }) =>
      (name.getText() === 'manager' || MANAGER_TYPE.test(type?.getText() ?? '')) &&
      !(questionToken || initializer),
  );
  if (handed) return handed.name.getText();
  const isCallback = ts.isCallExpression(parent) && OPENS_TRANSACTION.test(calledName(parent));
  return isCallback ? (parameters[0]?.name.getText() ?? '') : undefined;
}

/** The managers of the functions around a node. */
export function managersAround({ parent }) {
  if (!parent) return [];
  const own = ts.isFunctionLike(parent) ? managerOf(parent) : undefined;
  return own === undefined ? managersAround(parent) : [own, ...managersAround(parent)];
}

/** An expression, and what the names in it were declared as: `isFull`, and `rows.length >= max`. */
export function spelledOut(node, names) {
  const declared = nodesUnder(node, ts.isIdentifier).flatMap(({ text }) =>
    meaningsOf(text, node, names),
  );
  return [node, ...declared.map(({ initializer }) => initializer).filter(Boolean)];
}

/** Whether an identifier reads a name of this file: `ids`, `{ ids }`, `this.ids`; not a key, nor `other.ids`. */
export function readsName(node) {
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

/** The entity a repository's, a manager's or a query builder's call is about, or its table where that is named. */
export function entityOf(call, names) {
  const [target] = call.arguments;
  const argument = target?.getText() ?? '';
  if (CLASS_NAME.test(argument)) return argument;
  const { expression: receiver } = call.expression;
  if (!receiver) return undefined;
  const isQuoted = /^'\w+'$/.test(argument);
  if (isQuoted && (TAKES_TABLE.test(receiver.getText()) || isManager(receiver))) return target.text;
  if (ts.isCallExpression(receiver)) return entityOf(receiver, names);
  // `this.unscopedQuery(…)` is the base class's, over the `repository` it was given.
  const isUnscoped = calledName(call) === 'unscopedQuery';
  const name = isUnscoped ? 'repository' : (receiver.name ?? receiver).text;
  const held = meaningsOf(name, call, names).map(entityHeld).find(Boolean);
  const chained = wholeChain(call).getText();
  return held ?? chained.match(/\.(?:from|into)\('?(\w+)/)?.[1];
}

/** The tables a method call writes, or their entities. */
export function writtenBy(call, names) {
  const name = calledName(call);
  if (name !== 'query') return TYPEORM_WRITES.test(name) ? [entityOf(call, names)] : [];
  const [sql] = call.arguments;
  return sql ? tablesWritten(wordsOf(sql, names)) : [];
}
