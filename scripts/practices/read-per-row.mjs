/**
 * A query for each row of a loop takes as long as there are rows; one statement
 * takes them all, by their ids. A page, a batch, a poll and a retry are no rows,
 * and a write whose answer decides what the loop does next has to be waited for.
 */
import ts from 'typescript';
import { isApi, isProduction, SEED } from './support/paths.mjs';
import { calledName, nodesUnder } from './support/statements.mjs';

/** The array methods that call back once for each row. */
const EACH = /^(map|flatMap|forEach)$/;
/** What a loop calls a part of its rows. */
const BATCH = /(batch|chunk|page|slice)$/i;
/** A list written in the source, `SESSION_STATES`: as long as the code says, not as the data. */
const CLOSED_SET = /^[A-Z][A-Z0-9_]+\b/;

const CONNECTION = /^(Repository<|DataSource$|EntityManager$)/;
/** What a repository and a query builder call their reads and their writes. */
const READS = /^(find|count|exist|getMany|getOne|getRaw|getCount)/;
const WRITES = /^(insert|save|update|upsert|delete|remove|execute)$/;
const SQL_WRITES = /\b(INSERT\s+INTO|DELETE\s+FROM|UPDATE\s+\S+\s+(AS\s+\w+\s+)?SET)\b/i;

/** Another module's rows, or this one's, through a port, and how the ports name a read. */
const PORT = /(Repository|Lookup)Port$/;
const PORT_READS =
  /^(find|get|list|load|read|count|exists?|has|is|fetch|latest|last|resolve)(?=[A-Z]|$)|(Of|By|Since|Among)$/;
const QUERY = /\bnew (Find|Get|Count)\w*Query\(/;

const wordsOf = (node) => node.getText().match(/[A-Za-z_]\w*/g) ?? [];

/** `a.b(…).c(…)` as its calls in the order they run: `a.b(…)`, then the whole. */
function callsOf(chain) {
  const { expression: receiver } = chain.expression;
  return receiver && ts.isCallExpression(receiver) ? [...callsOf(receiver), chain] : [chain];
}

/** Whether a call is the last of its chain, and so stands for all of it. */
const isWholeChain = (node) =>
  ts.isCallExpression(node) &&
  !(ts.isPropertyAccessExpression(node.parent) && ts.isCallExpression(node.parent.parent));

/** The type of each name a file is given, `sessions` or `this.sessions`, and of the repositories it makes. */
function typesIn(source) {
  const types = new Map([['manager', 'EntityManager']]);
  (function walk(node) {
    if ((ts.isParameter(node) || ts.isPropertyDeclaration(node)) && node.type) {
      const isField = !ts.isParameter(node) || ts.isParameterPropertyDeclaration(node, node.parent);
      types.set(`${isField ? 'this.' : ''}${node.name.getText()}`, node.type.getText());
    }
    if (ts.isVariableDeclaration(node) && /\.getRepository\(\w+\)$/.test(node.getText())) {
      types.set(node.name.getText(), 'Repository<>');
    }
    ts.forEachChild(node, walk);
  })(source);
  return types;
}

/** `for (const row of rows)`, or the same by index. A step of more than one takes a batch. */
function takesRowByRow(loop) {
  if (ts.isForOfStatement(loop)) return true;
  if (!ts.isForStatement(loop) || !loop.condition || !loop.incrementor) return false;
  return (
    /\.length\b/.test(loop.condition.getText()) && /(\+\+|\+= 1)$/.test(loop.incrementor.getText())
  );
}

/** What a loop calls its row, or the place it is at: `row` of `const row of rows`, `i` of `i += 1`. */
const rowOf = ({ initializer, incrementor }) =>
  initializer?.declarations?.[0].name ?? nodesUnder(incrementor ?? initializer, ts.isIdentifier)[0];

/** What runs once for each row around a node: the body, what it calls the row, and the rows. */
function loopAround(node) {
  const { parent } = node;
  if (!parent) return null;
  if (parent.statement === node && takesRowByRow(parent)) {
    return { body: node, row: rowOf(parent), rows: parent.expression ?? parent.condition };
  }
  if (!ts.isFunctionLike(parent)) return loopAround(parent);
  const [row] = parent.parameters;
  const call = parent.parent;
  const isEach =
    ts.isCallExpression(call) && call.arguments[0] === parent && EACH.test(calledName(call));
  if (!isEach || !row || !ts.isPropertyAccessExpression(call.expression)) return null;
  return { body: parent.body, row: row.name, rows: call.expression.expression };
}

/** Whether a loop's rows are parts of many, by what it calls one or by going through it, or a closed set. */
function isBounded({ body, row, rows }) {
  if (BATCH.test(row.getText()) || CLOSED_SET.test(rows.getText())) return true;
  const names = wordsOf(row).join('|');
  const goesThrough = new RegExp(`\\b(${names})\\.(map|flatMap|filter)\\(|\\bof (${names})\\)`);
  return goesThrough.test(body.getText());
}

/** Whether a call is given the row, or something the body made from it. */
function isAboutRow(chain, { body, row }) {
  const names = new Set(wordsOf(row));
  (function walk(node) {
    if (ts.isVariableDeclaration(node)) for (const name of wordsOf(node.name)) names.add(name);
    ts.forEachChild(node, walk);
  })(body);
  const given = callsOf(chain).flatMap((call) => call.arguments.flatMap(wordsOf));
  return given.some((word) => names.has(word));
}

/** What a chain on a repository, a data source or a manager does. */
function statementOf(chain) {
  const names = callsOf(chain).map(calledName);
  if (names.includes('query')) return SQL_WRITES.test(chain.getText()) ? 'write' : 'read';
  if (names.some((name) => WRITES.test(name))) return 'write';
  return names.some((name) => READS.test(name)) ? 'read' : null;
}

/** Whether a chain asks the database something: 'read', 'write' or null. */
function queryOf(chain, types) {
  const [first] = callsOf(chain);
  if (first.arguments.some((argument) => argument.getText() === 'manager')) return 'write';
  if (calledName(first) === 'execute') return QUERY.test(first.getText()) ? 'read' : null;
  const type = types.get(first.expression.expression?.getText()) ?? '';
  if (CONNECTION.test(type)) return statementOf(chain);
  return PORT.test(type) && PORT_READS.test(calledName(first)) ? 'read' : null;
}

/** The method of the same class a chain starts with: `this.remind(token)`. */
function ownMethod(chain) {
  const [first] = callsOf(chain);
  if (first.expression.expression?.kind !== ts.SyntaxKind.ThisKeyword) return undefined;
  const owner = ts.findAncestor(chain, ts.isClassLike);
  return owner?.members.find((m) => m.body && m.name?.getText() === calledName(first));
}

/** What a call asks the database: itself, or in the method of its class it runs, callbacks left out. */
function queriesOf(chain, types) {
  const query = queryOf(chain, types);
  const method = ownMethod(chain);
  if (query || !method) return [query];
  const found = [];
  (function walk(node) {
    if (ts.isFunctionLike(node)) return;
    if (isWholeChain(node)) found.push(queryOf(node, types));
    ts.forEachChild(node, walk);
  })(method.body);
  return found;
}

/** Whether the loop goes by what a call answered, instead of only waiting for it. */
function isAnswerUsed(node) {
  const { parent } = node;
  if (ts.isAwaitExpression(parent) || ts.isParenthesizedExpression(parent))
    return isAnswerUsed(parent);
  return !(
    ts.isExpressionStatement(parent) ||
    ts.isReturnStatement(parent) ||
    ts.isArrowFunction(parent)
  );
}

export default {
  rule: '.agents/rules/nestjs-architecture.md#Reads',
  fix: 'Read what the rows need in one statement before the loop, by their ids, as `findForSessions` in `sessions/database/session-checkout.repository.ts` does; write them in one, as `inbound-events/database/inbound-event.repository.ts` does, and stage jobs with `stageJobs`. If they must go one at a time, say why on the line above: `// allow(read-per-row): <why>`.',
  excusable: true,
  reads: (path) => isApi(path) && isProduction(path) && path !== SEED,
  file(file) {
    const types = typesIn(file.source);
    (function walk(node) {
      ts.forEachChild(node, walk);
      if (!isWholeChain(node)) return;
      const loop = loopAround(node);
      if (!loop || isBounded(loop) || !isAboutRow(node, loop)) return;
      const queries = queriesOf(node, types);
      if (!queries.includes('read') && (!queries.includes('write') || isAnswerUsed(node))) return;
      const [row, rows] = [loop.row, loop.rows].map((part) => part.getText().replace(/\s+/g, ' '));
      file.hit(node, `a query for each \`${row}\` of \`${rows}\``);
    })(file.source);
  },
};
