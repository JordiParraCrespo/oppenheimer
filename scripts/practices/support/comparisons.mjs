/** Operators by what they ask: are two values the same, which is larger, is the first one there. */
import ts from 'typescript';

const { SyntaxKind } = ts;
const SAME = [SyntaxKind.EqualsEqualsEqualsToken, SyntaxKind.ExclamationEqualsEqualsToken];
const SIZE = [
  SyntaxKind.LessThanToken,
  SyntaxKind.LessThanEqualsToken,
  SyntaxKind.GreaterThanToken,
  SyntaxKind.GreaterThanEqualsToken,
];
const FALLBACKS = [SyntaxKind.QuestionQuestionToken, SyntaxKind.BarBarToken];

const isOneOf = (operators) => (node) =>
  ts.isBinaryExpression(node) && operators.includes(node.operatorToken.kind);

/** `===` and `!==`. */
export const comparesSameness = isOneOf(SAME);
/** `<`, `<=`, `>` and `>=`. */
export const comparesSize = isOneOf(SIZE);
/** `??` and `||`, which answer one of their sides as it is. */
export const isFallback = isOneOf(FALLBACKS);

/** Whether `outer` answers the value of `inner` as it is: parentheses, a cast, an arm of a choice. */
export function handsOn(outer, inner) {
  if (ts.isConditionalExpression(outer)) return outer.condition !== inner;
  return isFallback(outer) || ts.isParenthesizedExpression(outer) || ts.isAsExpression(outer);
}
