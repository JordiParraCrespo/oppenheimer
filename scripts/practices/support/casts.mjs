/** A value under what only says its type: its parentheses, and its casts. */
import ts from 'typescript';

export const isCast = (node) => ts.isAsExpression(node) || ts.isTypeAssertionExpression(node);

export function inParentheses(node) {
  return ts.isParenthesizedExpression(node) ? inParentheses(node.expression) : node;
}

/** What is under a value's casts and its `satisfies`. */
export function withoutCasts(node) {
  const value = inParentheses(node);
  return isCast(value) || ts.isSatisfiesExpression(value) ? withoutCasts(value.expression) : value;
}
