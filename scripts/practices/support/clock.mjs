/** The calls that ask what time it is, in code that has to be told. */
import ts from 'typescript';
import { handsOn } from './comparisons.mjs';

const CLOCK = /^(new Date(\(\))?|(globalThis\.)?(Date|Time|performance)\.now\(\))$/;

export const readsTheClock = (node) =>
  (ts.isNewExpression(node) || ts.isCallExpression(node)) && CLOCK.test(node.getText());

const { SyntaxKind } = ts;
const CONVERSIONS = ['toDate', 'toISOString', 'getTime', 'toEpochMilliseconds'];

export const isMath = (node, operator) =>
  ts.isBinaryExpression(node) && node.operatorToken.kind === operator;

/**
 * Whether an answer is worked out from the instant: compared, moved, or given to
 * a call whose answer is used. `revokedAt: now` and `this.setUpdatedAt(now);`
 * only write down when something happened.
 */
function isWeighed(node) {
  const { parent } = node;
  if (handsOn(parent, node)) return isWeighed(parent);
  if (ts.isBinaryExpression(parent)) return !isMath(parent, SyntaxKind.EqualsToken);
  if (ts.isPropertyAccessExpression(parent))
    return !CONVERSIONS.includes(parent.name.text) || isWeighed(parent.parent);
  if (ts.isCallExpression(parent)) return !ts.isExpressionStatement(parent.parent);
  const isNamed = ts.isPropertyAssignment(parent) || ts.isShorthandPropertyAssignment(parent);
  return isNamed && parent.name.getText() === 'now';
}

/** Where the instant goes: each use of the variable or the argument it is given to, or right here. */
function usesOf(node) {
  if (handsOn(node.parent, node)) return usesOf(node.parent);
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

/** Whether a rule's answer depends on an instant that it read itself. */
export const isAsked = (node) => readsTheClock(node) && usesOf(node).some(isWeighed);
