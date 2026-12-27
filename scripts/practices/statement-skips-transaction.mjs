/**
 * What a transaction runs on another connection is kept when the rest is rolled
 * back, misses what the transaction has written, and waits for ever on a row that
 * it has locked. The compiler says nothing: a repository has a connection of its
 * own, and a port whose `manager` may be left out works without one.
 */
import ts from 'typescript';
import { isApi, isProduction } from './support/paths.mjs';
import { calledName, callsOf, isWholeChain, nodesUnder } from './support/statements.mjs';

/** What runs its statements on a connection of its own. */
const CONNECTION = /^(Repository<|DataSource$|EntityManager$)/;
/** What does too, unless the call hands it a manager. */
const TAKES_A_MANAGER = /(^OutboxService|Repository|RepositoryPort)$/;
/** What a repository has from its base class, to read and to write with. */
const INHERITED = /^(scopedQuery|unscopedQuery|findOneById|insert|save\w*|delete)$/;

/** A query is only put together until the word that runs it: its SQL can go into a statement of the manager. */
const BUILDS = /^(createQueryBuilder|scopedQuery|unscopedQuery)$/;
const RUNS_WHAT_IS_BUILT = /^(execute|stream|get(One|Many|Raw|Count|Exists)\w*)$/;
const RUNS_NOTHING = /^(getRepository|getMetadata|create|merge)$/;
const ABOUT_THE_TABLE = /^this\.\w+\.(target|metadata)\b/;

const OPENS_TRANSACTION = /^(transaction|writeWithEvents)$/;

/** The name a function knows its transaction's manager by: '' for a callback that takes none, undefined outside one. */
function managerOf({ parameters, parent }) {
  const handed = parameters.find(
    ({ name, type, questionToken, initializer }) =>
      (name.getText() === 'manager' || type?.getText() === 'EntityManager') &&
      !(questionToken || initializer),
  );
  if (handed) return handed.name.getText();
  const isCallback = ts.isCallExpression(parent) && OPENS_TRANSACTION.test(calledName(parent));
  return isCallback ? (parameters[0]?.name.getText() ?? '') : undefined;
}

/** The managers of the functions around a node. */
function managersAround({ parent }) {
  if (!parent) return [];
  const own = ts.isFunctionLike(parent) ? managerOf(parent) : undefined;
  return own === undefined ? managersAround(parent) : [own, ...managersAround(parent)];
}

/**
 * `manager.query(…)`, `this.write(manager, row)` and `this.write({ manager, row })`; not
 * `this.write(this.notes.manager, row)`, and not what a callback does with it.
 */
function isHanded({ expression: { expression: receiver }, arguments: given }, managers) {
  const isManager = (node) =>
    ts.isIdentifier(node) && managers.includes(node.text) && !memberIn(node.parent);
  const isGiven = (node) => !ts.isFunctionLike(node) && nodesUnder(node, isManager).length > 0;
  return Boolean(receiver && isManager(receiver)) || given.some(isGiven);
}

/** `this.notes` in `this.notes.manager.query`, and `super.save` in itself. */
function memberIn(node) {
  if (!ts.isPropertyAccessExpression(node)) return undefined;
  const { kind } = node.expression;
  const isOwn = kind === ts.SyntaxKind.ThisKeyword || kind === ts.SyntaxKind.SuperKeyword;
  return isOwn ? node : memberIn(node.expression);
}

/** Where the class declares `this.name`: a field, a parameter of its constructor or a method. */
function declarationOf(member) {
  if (member.expression.kind !== ts.SyntaxKind.ThisKeyword) return undefined;
  const members = ts.findAncestor(member, ts.isClassLike)?.members ?? [];
  return members
    .flatMap((at) => (ts.isConstructorDeclaration(at) ? [...at.parameters] : at))
    .find(({ name }) => name?.getText() === member.name.text);
}

const typeOf = (member) => declarationOf(member)?.type?.getText() ?? '';

/** What the constant that a node names was made with: the closest one above it. */
function madeWith(used, { parent } = used) {
  const isParameter = parent?.parameters?.some(({ name }) => name.getText() === used.text);
  if (!parent || isParameter) return undefined;
  const constant = (parent.statements ?? [])
    .flatMap(({ declarationList }) => declarationList?.declarations ?? [])
    .find(({ name, end }) => name.getText() === used.text && end <= used.pos);
  return constant ? constant.initializer : madeWith(used, parent);
}

/** The calls that lead to the end of a chain, those of the constant it starts from included. */
function pathOf(chain) {
  const calls = callsOf(chain);
  const { expression: root } = calls[0].expression;
  const made = root && ts.isIdentifier(root) ? madeWith(root) : undefined;
  return made && ts.isCallExpression(made) ? [...pathOf(made), ...calls] : calls;
}

/** Whether calls on a connection run a statement, or only prepare one. */
function runs(calls) {
  if (ABOUT_THE_TABLE.test(calls[0].getText())) return false;
  const words = calls.map(calledName);
  if (!words.some((word) => BUILDS.test(word))) return !RUNS_NOTHING.test(words.at(-1));
  return words.some((word) => RUNS_WHAT_IS_BUILT.test(word));
}

/** `this.notes`, and `this.notes.manager`. */
function isConnection(node) {
  const member = memberIn(node);
  return (
    Boolean(member) && CONNECTION.test(typeOf(member)) && !ABOUT_THE_TABLE.test(node.getText())
  );
}

/** Whether a method of the class runs a statement when it is handed no manager: `rows(ids, manager = this.notes.manager)`. */
const runsAlone = ({ parameters, body }, seen) =>
  parameters.some(({ initializer }) => initializer && isConnection(initializer)) ||
  nodesUnder(body, isWholeChain).some((chain) => goesRound(chain, [], [...seen, body]));

/** Whether a chain runs a statement on a connection that is none of these managers'. */
function goesRound(chain, managers, seen = []) {
  const calls = pathOf(chain);
  const [first] = calls;
  if (isHanded(first, managers)) return false;
  // `sentSince(this.notes, since)`: the helper runs on what it is given.
  if (first.arguments.some(isConnection)) return true;
  const member = memberIn(first.expression);
  if (!member) return false;
  const declared = declarationOf(member);
  if (declared?.body) return !seen.includes(declared.body) && runsAlone(declared, seen);
  if (!declared) return INHERITED.test(member.name.text) && runs(calls);
  const type = typeOf(member);
  return TAKES_A_MANAGER.test(type) || (CONNECTION.test(type) && runs(calls));
}

export default {
  rule: 'apps/api/CONTRIBUTING.md#4. Insert and update boundaries',
  fix: 'Run it on the `manager` that the callback is handed, `manager.getRepository(X)` or `manager.query(…)`, and hand that `manager` to the method, the repository or the port that does it, as `provision` in `organizations/database/personal-workspace.repository.ts` does. A scoped read is a statement of the `manager` with the SQL of `this.scopedQuery(scope)` in it, as in `withLockedProject` of `projects/database/project.repository.ts`.',
  excusable: true,
  reads: (path) => isApi(path) && isProduction(path),
  on: {
    CallExpression(node, file) {
      if (!isWholeChain(node)) return;
      const managers = managersAround(node);
      if (managers.length === 0 || !goesRound(node, managers)) return;
      const [first] = callsOf(node);
      file.hit(
        node,
        `\`${file.textOf(first.expression)}\` past the \`manager\` of its transaction`,
      );
    },
  },
};
