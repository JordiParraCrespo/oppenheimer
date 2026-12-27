/** A rule that asks the clock what time it is instead of being told, so no spec can fix the instant. */
import ts from 'typescript';
import { readsTheClock } from './support/clock.mjs';
import { isBackend, isProduction } from './support/paths.mjs';

const { SyntaxKind } = ts;
const CONVERSIONS = ['toDate', 'toISOString', 'getTime', 'toEpochMilliseconds'];

const isDomain = (path) => isProduction(path) && path.includes('/domain/');
const isMath = (node, operator) =>
  ts.isBinaryExpression(node) && node.operatorToken.kind === operator;

/** `(…)`, and `given ?? …` and `isDone ? … : null`, which only choose what goes on. */
const isPassedThrough = (node, parent) =>
  ts.isParenthesizedExpression(parent) ||
  isMath(parent, SyntaxKind.QuestionQuestionToken) ||
  (ts.isConditionalExpression(parent) && parent.condition !== node);

/**
 * Whether an answer is worked out from the instant: compared, moved, or given to
 * a call whose answer is used. `revokedAt: now` and `this.setUpdatedAt(now);`
 * only write down when something happened.
 */
function isWeighed(node) {
  const { parent } = node;
  if (isPassedThrough(node, parent)) return isWeighed(parent);
  if (ts.isBinaryExpression(parent)) return !isMath(parent, SyntaxKind.EqualsToken);
  if (ts.isPropertyAccessExpression(parent))
    return !CONVERSIONS.includes(parent.name.text) || isWeighed(parent.parent);
  if (ts.isCallExpression(parent)) return !ts.isExpressionStatement(parent.parent);
  const isNamed = ts.isPropertyAssignment(parent) || ts.isShorthandPropertyAssignment(parent);
  return isNamed && parent.name.getText() === 'now';
}

/** Where the instant goes: each use of the variable or the argument it is given to, or right here. */
function usesOf(node) {
  if (isPassedThrough(node, node.parent)) return usesOf(node.parent);
  const holder = node.parent;
  if (!ts.isVariableDeclaration(holder) && !ts.isParameter(holder) && !ts.isBindingElement(holder))
    return [node];
  const uses = [];
  (function walk(inner) {
    if (ts.isIdentifier(inner) && inner.text === holder.name.getText()) uses.push(inner);
    ts.forEachChild(inner, walk);
  })(ts.findAncestor(holder, ts.isFunctionLike) ?? holder);
  return uses.filter((use) => use !== holder.name);
}

const isAsked = (node) => readsTheClock(node) && usesOf(node).some(isWeighed);

/** The rules whose instant has a default, by name, each with the place of that argument. */
function rulesWithADefault(tree, parse) {
  const rules = new Map();
  const visit = (node) => {
    if (ts.isParameter(node) && node.initializer && isAsked(node.initializer))
      rules.set(node.parent.name?.getText(), node.parent.parameters.indexOf(node));
    ts.forEachChild(node, visit);
  };
  for (const path of tree.list('apps/api/src/').filter(isDomain)) {
    const text = tree.read(path);
    if (text.includes('= new Date()')) visit(parse(path, text));
  }
  return rules;
}

function findingAt(node, file) {
  if (isDomain(file.path) && isAsked(node)) {
    const { parent } = node;
    const hasOther = ts.isParameter(parent) || isMath(parent, SyntaxKind.QuestionQuestionToken);
    return hasOther ? 'a caller may leave the instant out' : 'the rule reads the clock itself';
  }
  if (!ts.isCallExpression(node)) return null;
  const name = (node.expression.name ?? node.expression).getText();
  const isLeftOut = node.arguments.length <= file.facts.get(name);
  return isLeftOut ? `${name} is called without its instant, so it reads the clock` : null;
}

export default {
  rule: '.agents/rules/nestjs-architecture.md#Domain layer',
  fix: 'Make the instant a required argument, `isExpired(now: Date)`, and let the handler or the processor read the clock once and pass it. Only a stamp, `this.setUpdatedAt(new Date())`, may read it in `domain/`.',
  excusable: true,
  reads: (path) => isBackend(path) && isProduction(path),
  prepare: (tree, { parse }) => rulesWithADefault(tree, parse),
  file(file) {
    (function walk(node) {
      const finding = findingAt(node, file);
      if (finding) file.hit(node, finding);
      ts.forEachChild(node, walk);
    })(file.source);
  },
};
