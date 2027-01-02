/**
 * A cap on how many rows there may be is counted by the write that adds one,
 * under a lock. Counted before it, or there with no lock, two requests that come
 * together both find room, and both write.
 */
import ts from 'typescript';
import { comparesSameness, comparesSize, subtracts } from '../support/comparisons.mjs';
import { wordsIn } from '../support/constants.mjs';
import { isApi, isProduction } from '../support/paths.mjs';
import {
  calledName,
  helperOf,
  isFunction,
  isHandedManager,
  isOfFile,
  meaningsOf,
  methodCallsIn,
  namesIn,
  nodesUnder,
  readsName,
  spelledOut,
  takesLock,
} from '../support/statements.mjs';

/** `TOKENS_MAX`, `MAX_TOKENS`, `WATCHES_PER_BOT`, and the same handed in: `limits.maxRuns`, `max`, `cap`. */
const CAP = /(^|_)(MAX|LIMIT|CAP|PER)(_|$)|^(max|cap)([A-Z]|$)|(^l|L)imit$/;
/** A write by one of these names adds no row, so nothing has to find room. `closeAndOpenNext` and `updateOrInsert` may. */
const ADDS_NONE =
  /^(archive|cancel|clear|close|delete|expire|finish|mark|pause|prune|purge|remove|resume|retire|revoke|touch|update)(?!\w*(And|Or)[A-Z])/;
/** `isFull`, not `issue`. */
const READS = /^(find|count|exists|list|get|read|is|has)(?![a-z])/;
const INSERTS = /INSERT\s+INTO|\.(insert|save)\(/;
/** `notes.count(…)`, `findAndCount(…)` and the `count(*)` of SQL, not `accountOf(…)`. */
const COUNTS = /(\bcount|Count|COUNT)(?![a-z])\w*\(/;
/** `job.attempts + 1 >= max`, `rows.length === MAX_ROWS_PER_INSERT`: how often, or how many at a time, has a cap too. */
const TRIES_OR_BATCH = new Set(
  wordsIn('attempt attempted retry retried try tried batch chunk insert'),
);

const isNothing = (node) => /^(null|undefined)$/.test(node.getText());
/** `held >= NOTES_MAX`, `held === NOTES_MAX`, `NOTES_MAX - held`, not `max === null`. `capIn` drops what has no cap in it. */
const compares = (node) =>
  comparesSize(node) || subtracts(node) || (comparesSameness(node) && !isNothing(node.right));
/** Not the `max - held` of `max - held <= 0`, which is asked already. */
const isWhole = (node) =>
  compares(node) &&
  !ts.findAncestor(node.parent, (at) => (ts.isFunctionLike(at) ? 'quit' : compares(at)));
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
  const compared = nodesUnder(expression, isWhole).map((node) => [node, capIn(node)]);
  const asked = nodesUnder(expression, asksFunction).map((call) => [
    call,
    policies.get(calledName(call)) ?? capIn(call),
  ]);
  return [...compared, ...asked].filter(([, cap]) => cap);
}

/** Under a name of its own, the declaration still says what a value is: `{ total: held } = await …`. */
const declarationOf = (node) => (ts.isVariableDeclaration(node.parent) ? node.parent : node);

/** The port whose rows are counted: by its `count…`, or as the `length`, the `total` or the `count` of what it found. */
function portCounted(node, names) {
  const said = spelledOut(node, names)
    .map((at) => declarationOf(at).getText())
    .join('\n');
  const counted = said.match(/this\.(\w+)\.count\w*\(/);
  const isCounted = /\b(length|total|count)\b/.test(said);
  const found = isCounted ? said.match(/this\.(\w+)\.find\w*\(/) : null;
  return (counted ?? found)?.[1];
}

/** The write that this port is asked for here and that may add a row, where none of them is handed the cap. */
function writeWithout(cap, port, source) {
  const isAdded = (name) => !READS.test(name) && !ADDS_NONE.test(name);
  const writes = methodCallsIn(source).filter(
    (call) => call.expression.expression.getText() === `this.${port}` && isAdded(calledName(call)),
  );
  return writes.some((call) => call.getText().includes(cap)) ? undefined : writes[0];
}

/** `this.flags.serialized(async (manager) => …)`: the port holds its lock while the work runs that it is handed. */
const isInSerialized = (node) =>
  Boolean(
    ts.findAncestor(node, (at) => ts.isCallExpression(at) && calledName(at) === 'serialized'),
  );

/** What a node is in and the file can ask for by name: a method, a function, or `const work = async (manager) => …`. */
const namedAround = (node) =>
  ts.findAncestor(
    node.parent,
    (at) => isFunction(at) || (ts.isVariableDeclaration(at) && ts.isFunctionLike(at.initializer)),
  );

/** Under that lock: there, or in what the file asks for under it alone, by as many steps as it takes. */
function isSerialized(node, names, seen = []) {
  if (isInSerialized(node)) return true;
  const named = namedAround(node);
  if (seen.includes(named)) return false;
  const isAsk = (at) => readsName(at) && meaningsOf(at.text, at, names).includes(named);
  const asks = nodesUnder(node.getSourceFile(), isAsk);
  return asks.length > 0 && asks.every((ask) => isSerialized(ask, names, [...seen, named]));
}

/** Outside a repository: a refusal at the cap, by a count that the same port's write does not take again. */
function countsBeforeTheWrite({ source, facts }) {
  const names = namesIn(source);
  const asked = nodesUnder(source, ts.isIfStatement)
    .filter(isRefusal)
    .flatMap(({ expression }) => spelledOut(expression, names))
    .flatMap((said) => capsAsked(said, facts));
  // By node: one count is one hit, however many refusals read it.
  return [...new Map(asked)].flatMap(([node, cap]) => {
    const port = portCounted(node, names);
    const write = port && !isSerialized(node, names) && writeWithout(cap, port, source);
    if (!write) return [];
    return [[node, `${cap} before \`${port}.${calledName(write)}\`, which is not handed it`]];
  });
}

/** The words of the names in a node. What a method is handed, `{ where: { batchId } }`, says nothing of its answer. */
function wordsNamed(node) {
  if (ts.isIdentifier(node)) return wordsIn(node.text);
  const asksMethod = ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression);
  const words = [];
  ts.forEachChild(asksMethod ? node.expression : node, (child) => {
    words.push(...wordsNamed(child));
  });
  return words;
}

/** Whether a cap is on tries or on a batch. Rows that are counted are rows, whatever they are called. */
function isOfTriesOrBatch(node, names) {
  const said = spelledOut(node, names).map(declarationOf);
  const isCounted = said.some((at) => COUNTS.test(at.getText()));
  return !isCounted && said.flatMap(wordsNamed).some((word) => TRIES_OR_BATCH.has(word));
}

/** `grantWithin(manager, grant, maxGrants)`: a write that is handed the cap. One of this file is read for its own lock. */
function isWriteUnder(call) {
  const helper = helperOf(call);
  const isWrite = helper
    ? INSERTS.test(helper.getText())
    : isHandedManager(call) && !READS.test(calledName(call));
  return isWrite && Boolean(capIn(call));
}

/**
 * In a repository: a cap that a method which inserts holds something to, with no lock on it by
 * then. A lock that the method takes itself passes after the count too.
 */
function countsWithoutLock({ source, facts }) {
  const names = namesIn(source);
  const writers = nodesUnder(source, isOfFile).filter((at) => INSERTS.test(at.getText()));
  const writerAround = (node) => ts.findAncestor(node, (at) => writers.includes(at));
  const asked = writers.flatMap((writer) =>
    nodesUnder(writer, ts.isIfStatement)
      .filter(({ expression }) => !takesLock(writer, expression))
      .flatMap(({ expression }) => spelledOut(expression, names))
      .flatMap((said) => capsAsked(said, facts))
      // A cap in another writer, which a name led to, is read with that one and its lock.
      .filter(([node]) => (writerAround(node) ?? writer) === writer),
  );
  const isHandedOn = (node) => nodesUnder(node, ts.isCallExpression).some(isWriteUnder);
  return [...new Map(asked)]
    .filter(([node]) => !isHandedOn(node) && !isOfTriesOrBatch(node, names))
    .map(([node, cap]) => [node, `${cap} with no lock`]);
}

export default {
  rule: '.agents/rules/nestjs-architecture.md#A limit, a side effect or a loop is part of the write',
  fix: 'Hand the cap to the write, which counts under a lock and answers that it is full: `this.skills.insert(skill, BOT_SKILLS_MAX)`, as `insertWithinLimit` in `apps/api/src/api-tokens/database/api-token.repository.ts` does it. In a repository, a cap that is on no rows says so in a sentence above it: `// allow(count-then-insert): <why>`.',
  excusable: true,
  reads: (path) => isApi(path) && isProduction(path) && !path.includes('/domain/'),
  prepare: capsOfPolicies,
  file(file) {
    const isRepository = file.path.includes('/database/');
    const counts = isRepository ? countsWithoutLock(file) : countsBeforeTheWrite(file);
    for (const [node, said] of counts) {
      file.hit(node, `counts against ${said}`, { excusable: isRepository });
    }
  },
};
