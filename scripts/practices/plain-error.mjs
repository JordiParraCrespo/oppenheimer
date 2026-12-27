/**
 * A plain `Error` reaches a client as a 500 that says nothing. It is right only
 * where nobody waits for an answer, or where the code makes the state
 * impossible, and the comment beside it says which.
 */
import ts from 'typescript';
import { isFallback } from './support/comparisons.mjs';
import { isBackend, isProduction } from './support/paths.mjs';

const PLAIN = /^(Aggregate|Eval|Range|Reference|Syntax|Type|URI)?Error$/;

/** The assertions a package hands to specs: they fail a test, never a request. */
const FOR_SPECS = /\/src\/testing\//;

/** Whether `outer` answers the value of `inner` as it is: parentheses, a cast, an arm of a choice. */
function handsOn(outer, inner) {
  if (ts.isConditionalExpression(outer)) return outer.condition !== inner;
  return isFallback(outer) || ts.isParenthesizedExpression(outer) || ts.isAsExpression(outer);
}

function isThrownByName({ name, parent }) {
  const scope = ts.findAncestor(parent, (node) => ts.isBlock(node) || ts.isSourceFile(node));
  return new RegExp(`\\b(throw|reject\\()\\s*${name.getText()}\\b`).test(scope.getText());
}

/**
 * Whether an error built here is raised: thrown, rejected with, or answered by
 * a helper for its caller to throw. One that is logged, compared, or the
 * `cause` of a named error is not.
 */
function isRaised(node) {
  if (handsOn(node.parent, node)) return isRaised(node.parent);
  const { parent } = node;
  if (ts.isCallExpression(parent)) return /(^|\.)reject$/.test(parent.expression.getText());
  if (ts.isVariableDeclaration(parent)) return isThrownByName(parent);
  return ts.isThrowStatement(parent) || ts.isReturnStatement(parent) || ts.isArrowFunction(parent);
}

function findPlainError(node, file) {
  const name = file.textOf(node.expression);
  if (PLAIN.test(name) && isRaised(node)) file.hit(node, `a plain ${name}, with no reason for it`);
}

export default {
  rule: '.agents/rules/nestjs-architecture.md#Only `AppError` gets a code — never throw a bare Nest exception',
  fix: 'Raise a named class of the module’s catalog (`application/<module>-errors.factory.ts`). If no client waits for this error, or the code makes the state impossible, say which on the line above it: `// allow(plain-error): <why>`.',
  excusable: true,
  reads: (path) => isBackend(path) && isProduction(path) && !FOR_SPECS.test(path),
  on: { NewExpression: findPlainError, CallExpression: findPlainError },
};
