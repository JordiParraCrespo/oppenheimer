/** One ternary picks between two values; a second inside it has to be worked out by hand. */
import ts from 'typescript';
import { isProduction, isSpec } from '../support/paths.mjs';

/** `a && b`, `a || b`, `a ?? b`: what comes out is one of the two. */
const isEither = (node) =>
  ts.isBinaryExpression(node) && ['&&', '||', '??'].includes(node.operatorToken.getText());

/**
 * Whether a ternary is a value of another: right inside it, or as what `b ?? (…)` falls back to
 * in one of its branches. In a condition such an operand is one of the things asked.
 */
function isInAnother(ternary) {
  let value = ternary;
  let isOperand = false;
  while (ts.isParenthesizedExpression(value.parent) || isEither(value.parent)) {
    value = value.parent;
    isOperand ||= isEither(value);
  }
  const outer = value.parent;
  return ts.isConditionalExpression(outer) && !(isOperand && outer.condition === value);
}

export default {
  rule: '.agents/rules/readable-code.md#Branches',
  fix: 'Return early from a named function, use a switch, or look the value up in a table.',
  reads: (path) => isProduction(path) || isSpec(path),
  on: {
    ConditionalExpression(node, file) {
      if (isInAnother(node)) file.hit(node, 'a ternary inside a ternary');
    },
  },
};
