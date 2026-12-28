/**
 * A cap on how many rows there may be is counted by the write that adds one,
 * under a lock. Counted before it, or there with no lock, two requests that come
 * together both find room, and both write.
 */
import ts from 'typescript';
import { comparesSameness, comparesSize } from './support/comparisons.mjs';
import { isApi, isProduction } from './support/paths.mjs';
import {
  calledName,
  isFunction,
  methodCallsIn,
  namesIn,
  nodesUnder,
  spelledOut,
  takesLock,
} from './support/statements.mjs';

/** `TOKENS_MAX`, `MAX_TOKENS`, `WATCHES_PER_BOT`, and the same handed in: `limits.maxRuns`, `max`, `cap`. */
const CAP = /(^|_)(MAX|LIMIT|CAP|PER)(_|$)|^(max|cap)([A-Z]|$)|(^l|L)imit$/;
const READS = /^(find|count|exists|list|get|read|is|has)/;
const INSERTS = /INSERT\s+INTO|\.(insert|save)\(/;

const isNothing = (node) => /^(null|undefined)$/.test(node.getText());
/** `held >= NOTES_MAX`, `held === NOTES_MAX`, not `max === null`. `capIn` drops what has no cap in it. */
const compares = (node) => comparesSize(node) || (comparesSameness(node) && !isNothing(node.right));
const asksFunction = (node) => ts.isCallExpression(node) && ts.isIdentifier(node.expression);
const capIn = (node) =>
  nodesUnder(node, (at) => ts.isIdentifier(at) && CAP.test(at.text)).at(0)?.text;

const isRefusal = ({ thenStatement }) => nodesUnder(thenStatement, ts.isThrowStatement).length > 0;

/** The policies that compare something with a cap: each one's name, and the cap. */
function capsOfPolicies(tree, { parse }) {
  const caps = new Map();
  for (const path of tree.list('apps/api/src')) {
    if (!path.endsWith('.policy.ts')) continue;
    for (const comparison of nodesUnder(parse(path, tree.read(path)), compares)) {
      const policy = ts.findAncestor(comparison, ts.isFunctionLike);
      const name = policy?.name ?? policy?.parent.name;
      const cap = capIn(comparison);
      if (name && cap) caps.set(name.getText(), cap);
    }
  }
  return caps;
}

/** What an expression holds to a cap, by comparing or by asking a policy that does: `[node, cap]`. */
function capsAsked(expression, policies) {
  const compared = nodesUnder(expression, compares).map((node) => [node, capIn(node)]);
  const asked = nodesUnder(expression, asksFunction).map((call) => [
    call,
    policies.get(calledName(call)) ?? capIn(call),
  ]);
  return [...compared, ...asked].filter(([, cap]) => cap);
}

/** A node in words. `{ total: held } = await …`: under a name of its own, the declaration still says what it is. */
const declaredAs = (node) => (ts.isVariableDeclaration(node.parent) ? node.parent : node).getText();

/** The port whose rows are counted: by its `count…`, or as the `length`, the `total` or the `count` of what it found. */
function portCounted(node, names) {
  const said = spelledOut(node, names).map(declaredAs).join('\n');
  const counted = said.match(/this\.(\w+)\.count\w*\(/);
  const isCounted = /\b(length|total|count)\b/.test(said);
  const found = isCounted ? said.match(/this\.(\w+)\.find\w*\(/) : null;
  return (counted ?? found)?.[1];
}

/** Whether that port is asked to write here, and no write of its is handed the cap. */
function writesWithout(cap, port, source) {
  const writes = methodCallsIn(source).filter(
    (call) =>
      call.expression.expression.getText() === `this.${port}` && !READS.test(calledName(call)),
  );
  return writes.length > 0 && !writes.some((call) => call.getText().includes(cap));
}

/** Outside a repository: a refusal at the cap, by a count that the same port's write does not take again. */
function countsBeforeTheWrite({ source, facts }) {
  const names = namesIn(source);
  const asked = nodesUnder(source, ts.isIfStatement)
    .filter(isRefusal)
    .flatMap(({ expression }) => spelledOut(expression, names))
    .flatMap((said) => capsAsked(said, facts));
  // By node: one count is one hit, however many refusals read it.
  return [...new Map(asked)].filter(([node, cap]) => {
    const port = portCounted(node, names);
    return port && writesWithout(cap, port, source);
  });
}

/** An expression, what its names were declared as, and what the names in that were. */
function ledTo(node, names, seen = new Set()) {
  if (seen.has(node)) return [];
  seen.add(node);
  const [, ...declared] = spelledOut(node, names);
  return [node, ...declared.flatMap((next) => ledTo(next, names, seen))];
}

/** A field of something, `job.attempts`, or the same taken out of it: `{ attempts } = job`. */
function isField(node) {
  const { name } = node.parent;
  return ts.isPropertyAccessExpression(node) || Boolean(name && ts.isObjectBindingPattern(name));
}

/**
 * Whether a comparison holds a number of rows to its cap: what says that it is a count, how many were
 * read, or what a call answered. How often a job was tried and how full a batch is have a cap too.
 */
function countsRows({ left, right }, names) {
  const parts = ledTo(capIn(left) ? right : left, names);
  const said = parts.map(declaredAs).join('\n');
  if (/\bcount\w*\(|\b(count|total)\b/i.test(said)) return true;
  const isLength = /\b(length|size)\b/.test(said);
  return /\bawait\b/.test(said) && (isLength || !parts.some(isField));
}

/** In a repository: a cap that a method which inserts holds the rows to, and takes no lock. */
function countsWithoutLock({ source }) {
  const names = namesIn(source);
  const compared = nodesUnder(source, isFunction)
    .filter((method) => INSERTS.test(method.getText()) && !takesLock(method))
    .flatMap((method) => nodesUnder(method, ts.isIfStatement))
    .flatMap(({ expression }) => spelledOut(expression, names))
    .flatMap((said) => nodesUnder(said, compares));
  return [...new Set(compared)]
    .filter((node) => capIn(node) && countsRows(node, names))
    .map((node) => [node, capIn(node)]);
}

export default {
  rule: '.agents/rules/nestjs-architecture.md#A limit, a side effect or a loop is part of the write',
  fix: 'Hand the cap to the write, which counts under a lock and answers that it is full: `this.skills.insert(skill, BOT_SKILLS_MAX)`, as `insertWithinLimit` in `apps/api/src/api-tokens/database/api-token.repository.ts` does it.',
  reads: (path) => isApi(path) && isProduction(path) && !path.includes('/domain/'),
  prepare: capsOfPolicies,
  file(file) {
    const isRepository = file.path.includes('/database/');
    const counts = isRepository ? countsWithoutLock(file) : countsBeforeTheWrite(file);
    const where = isRepository ? 'with no lock' : 'before the write that adds a row';
    for (const [node, cap] of counts) file.hit(node, `counts against ${cap} ${where}`);
  },
};
