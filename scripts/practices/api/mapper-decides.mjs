/**
 * A mapper translates what was loaded. When it also picks what a missing value
 * becomes, or compares two to name a state, that rule lives where no test of
 * the domain sees it, and the next reader of the same row answers another way.
 */
import ts from 'typescript';
import { withoutCasts } from '../support/casts.mjs';
import { readsTheClock } from '../support/clock.mjs';
import { comparesSameness, comparesSize } from '../support/comparisons.mjs';
import { isApi, isProduction } from '../support/paths.mjs';
import { nodesUnder } from '../support/statements.mjs';

const { SyntaxKind } = ts;

/** A name of the code's own (`none`, `UTC`). A sentence has spaces, a symbol has no letters. */
const STATE = /^[a-z][\w-]+$/i;
/** Words for "not known", which is what a missing value already says. */
const PLACEHOLDER = /^(unknown|error)$/i;
const CONSTANT = /^[A-Z][A-Z0-9_]+$/;
const TODAY = /^(now|today)$/;
/** A type that loads. GitHub's `Repository` is a value, TypeORM's takes an entity. */
const LOADER = /^Repository<|(Port|Adapter|Service|Bus)$/;
/** Whether something is there to be asked: by its type, or because the constructor takes it. That may take another mapper. */
const isAsked = (parameter, type) =>
  LOADER.test(type) || (ts.isConstructorDeclaration(parameter.parent) && !/Mapper$/.test(type));

const FALLBACK = new Set([
  SyntaxKind.QuestionQuestionToken,
  SyntaxKind.QuestionQuestionEqualsToken,
  SyntaxKind.BarBarToken,
  SyntaxKind.BarBarEqualsToken,
]);

const isOperation = (node, operators) =>
  ts.isBinaryExpression(node) && operators.has(node.operatorToken.kind);
const isLiteral = (node) => ts.isStringLiteralLike(node) || ts.isNumericLiteral(node);
const isState = (node) =>
  ts.isStringLiteralLike(node) && STATE.test(node.text) && !PLACEHOLDER.test(node.text);

/** The states a branch answers with, alone or inside an object it builds. */
const statesIn = (node) =>
  nodesUnder(node, isState).filter(({ parent }) => !comparesSameness(parent));

/** What this file imports from a `domain/` folder: a rule's answer or its constant. */
function domainNames({ source }) {
  const imports = source.statements.filter(
    (node) => ts.isImportDeclaration(node) && /\/domain\//.test(node.moduleSpecifier.text),
  );
  return new Set(
    imports.flatMap((node) => nodesUnder(node, ts.isImportSpecifier)).map(({ name }) => name.text),
  );
}

function asksDomain(call, file) {
  const name = file.textOf(call.expression);
  return /default/i.test(name) || domainNames(file).has(name);
}

/** Words for a model or a person, where `none` is how a missing value is said. */
function isWords(node, file) {
  const value = withoutCasts(node);
  if (ts.isCallExpression(value)) {
    return /^promptText$|\.join$/.test(file.textOf(value.expression));
  }
  return ts.isTemplateExpression(value) || (ts.isStringLiteralLike(value) && / /.test(value.text));
}

function isInWords(node, file) {
  if (isWords(node, file)) return true;
  return Boolean(node.parent) && !ts.isStatement(node) && isInWords(node.parent, file);
}

/** Whether whoever wrote the line picked this value: a state, a constant, a policy's answer. */
function isPicked(value, file) {
  const node = withoutCasts(value);
  if (isWords(node, file)) return false;
  if (ts.isIdentifier(node)) return CONSTANT.test(node.text) || domainNames(file).has(node.text);
  if (ts.isPropertyAccessExpression(node)) {
    return CONSTANT.test(node.name.text) || isPicked(node.expression, file);
  }
  if (ts.isCallExpression(node)) return asksDomain(node, file);
  return statesIn(node).length > 0;
}

/** The same for what a missing value becomes, where a number or `true` is a pick as well. */
function isPickedDefault(value, file) {
  const node = withoutCasts(value);
  if (ts.isNumericLiteral(node)) return node.text !== '0';
  return node.kind === SyntaxKind.TrueKeyword || isPicked(node, file);
}

/** What an expression reads: `row.failures` and `since` in `row.failures > 0 && since`. */
function pathsIn(node, file) {
  if (ts.isCallExpression(node)) {
    const callee = ts.isPropertyAccessExpression(node.expression)
      ? [node.expression.expression]
      : [];
    return [...callee, ...node.arguments].flatMap((part) => pathsIn(part, file));
  }
  if (ts.isIdentifier(node) || ts.isPropertyAccessExpression(node)) {
    return node.text === 'undefined' ? [] : [file.textOf(node).replaceAll('?.', '.')];
  }
  const paths = [];
  ts.forEachChild(node, (child) => {
    paths.push(...pathsIn(child, file));
  });
  return paths;
}

const isChoice = (node) => ts.isIfStatement(node) || ts.isConditionalExpression(node);

/** What a branch answers: the value it returns or assigns, or else the statement it runs. */
function answerOf(branch) {
  if (ts.isBlock(branch) && branch.statements.length === 1) return answerOf(branch.statements[0]);
  if (ts.isReturnStatement(branch) && branch.expression) return withoutCasts(branch.expression);
  const isAssigning =
    ts.isExpressionStatement(branch) &&
    isOperation(branch.expression, new Set([SyntaxKind.EqualsToken]));
  return isAssigning ? withoutCasts(branch.expression.right) : withoutCasts(branch);
}

function statementsAfter(node) {
  const siblings = node.parent.statements ?? [];
  return siblings.slice(siblings.indexOf(node) + 1);
}

/** What runs after an `if` that returned: the next case of the same choice. */
function nextCase(node) {
  const [next] = statementsAfter(node);
  const isReturning = nodesUnder(node.thenStatement, ts.isReturnStatement).length > 0;
  const isCase = next && (ts.isIfStatement(next) || ts.isReturnStatement(next));
  return isReturning && isCase ? next : undefined;
}

/** A ternary, an `if … else if` or a run of early returns, as the cases it tries in order. */
function casesOf(node) {
  if (!isChoice(node)) return [{ answer: answerOf(node) }];
  const isIf = ts.isIfStatement(node);
  const condition = isIf ? node.expression : node.condition;
  const answer = answerOf(isIf ? node.thenStatement : node.whenTrue);
  const rest = isIf ? (node.elseStatement ?? nextCase(node)) : withoutCasts(node.whenFalse);
  return [{ node, condition, answer }, ...(rest ? casesOf(rest) : [])];
}

/** `rows.length > 0` asks whether there are any, and only `failures > 0` weighs a number. */
const isAnyLeft = ({ left, right }) =>
  ts.isPropertyAccessExpression(left) && left.name.text === 'length' && right.text === '0';

const isNaming = ({ answer }) => statesIn(answer).length > 0;

/** Why a choice is a rule and not one stored value under its public name, or null when it is not. */
function ruleIn(cases, file) {
  const naming = cases.filter(isNaming);
  if (naming.length === 0 || cases.some(({ answer }) => isWords(answer, file))) return null;
  const conditions = cases.flatMap(({ condition }) => condition ?? []);
  const sizes = conditions.flatMap((node) => nodesUnder(node, comparesSize));
  if (sizes.length > 0 && (naming.length > 1 || !sizes.every(isAnyLeft))) {
    return 'a comparison that picks a state';
  }
  const [first, ...others] = naming.flatMap(({ condition }) =>
    condition ? [pathsIn(condition, file)] : [],
  );
  const isOneFact = first?.some((path) => others.every((paths) => paths.includes(path)));
  return others.length > 0 && !isOneFact ? 'a state picked from several facts' : null;
}

/** Whether what follows reads the value a condition tests: its other answer is then a default. */
function isReadBack(condition, rest, file) {
  const tested = pathsIn(condition, file);
  const read = rest.flatMap((node) => pathsIn(node, file));
  return read.some((path) => tested.some((t) => `${path}.`.startsWith(`${t}.`)));
}

/** A `??` in other words: `known(x) ? x : 'none'`, or `if (!x) return NONE` before `x` is read. */
function defaultIn(node, file) {
  const isIf = ts.isIfStatement(node);
  const condition = isIf ? node.expression : node.condition;
  if (nodesUnder(condition, isLiteral).length > 0) return null;
  const branches = isIf ? [answerOf(node.thenStatement)] : [node.whenTrue, node.whenFalse];
  const picked = branches.filter((branch) => isPickedDefault(branch, file));
  const rest = isIf ? statementsAfter(node) : branches.filter((branch) => branch !== picked[0]);
  return picked.length === 1 && isReadBack(condition, rest, file) ? picked[0] : null;
}

function hitChoices(file) {
  const seen = new Set();
  for (const node of nodesUnder(file.source, isChoice)) {
    if (seen.has(node) || isInWords(node, file)) continue;
    const cases = casesOf(node);
    for (const { node: tried } of cases) seen.add(tried);
    const picked = defaultIn(node, file);
    const rule = ruleIn(cases, file) ?? (picked && `a default picked here: ${file.textOf(picked)}`);
    if (rule) file.hit(cases.find(isNaming)?.node ?? node, rule);
  }
}

/** A default in a signature: not `places = 2` or `isFull = true`, which say how to print. */
function hitDefault(node, file) {
  if (!node.initializer) return;
  const asked = nodesUnder(node.initializer, (n) => ts.isCallExpression(n) && asksDomain(n, file));
  if (asked.length > 0 || isPicked(node.initializer, file)) {
    file.hit(node, `a default picked here: ${file.textOf(node.initializer)}`);
  }
}

function hitClock(node, file) {
  if (readsTheClock(node)) file.hit(node, `the clock read here: ${file.textOf(node)}`);
}

export default {
  rule: '.agents/rules/nestjs-architecture.md#Mapper',
  fix: 'Decide it in `domain/` (an entity method or a `*.policy.ts`, as `hostStatusOf` in `hosts/domain/presence/host-status.policy.ts`) and have the mapper copy the answer. What it has to know, `now` and other rows included, is an argument.',
  reads: (path) => isApi(path) && isProduction(path) && path.endsWith('.mapper.ts'),
  file: hitChoices,
  on: {
    AwaitExpression: (node, file) => file.hit(node, 'a mapper that loads'),
    Parameter(node, file) {
      if (node.type && isAsked(node, file.textOf(node.type))) file.hit(node, 'a mapper that loads');
      hitDefault(node, file);
    },
    BindingElement: hitDefault,
    NewExpression: hitClock,
    CallExpression: hitClock,
    BinaryExpression(node, file) {
      if (comparesSize(node) && nodesUnder(node, (n) => TODAY.test(n.text)).length > 0) {
        file.hit(node, 'a comparison with today');
      }
      if (!isOperation(node, FALLBACK) || !isPickedDefault(node.right, file)) return;
      if (isWords(node.left, file) || isInWords(node, file)) return;
      file.hit(node, `a default picked here: ${file.textOf(node.right)}`);
    },
  },
};
