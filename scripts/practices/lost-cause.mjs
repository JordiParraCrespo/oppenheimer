/**
 * An error raised in place of the one a `catch` caught keeps it as its `cause`,
 * or the log says what the client was told and never what went wrong.
 */
import ts from 'typescript';
import { isFallback } from './support/comparisons.mjs';
import { isBackend, isProduction } from './support/paths.mjs';

/** What BullMQ's worker reads as "put this job back": a signal, with no failure in it. */
const SIGNALS = /^(Delayed|Waiting|WaitingChildren)Error$/;

/** What an expression can be: itself, or each arm of a choice, without parentheses and casts. */
function valuesOf(node) {
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node))
    return valuesOf(node.expression);
  if (ts.isConditionalExpression(node))
    return [...valuesOf(node.whenTrue), ...valuesOf(node.whenFalse)];
  if (isFallback(node)) return [...valuesOf(node.left), ...valuesOf(node.right)];
  return [node];
}

const hasCause = (argument) =>
  ts.isObjectLiteralExpression(argument) &&
  argument.properties.some((property) => property.name?.getText() === 'cause');

/** Whether a raised error is a new one that was not handed what the `catch` caught. */
function losesWhatWasCaught(raised, caught) {
  if (!ts.isNewExpression(raised) && !ts.isCallExpression(raised)) return false;
  if (SIGNALS.test(raised.expression.getText())) return false;
  const given = (raised.arguments ?? []).flatMap(valuesOf);
  return !given.some((argument) => argument.getText() === caught || hasCause(argument));
}

/** The `throw`s of a `catch` itself: not those of a function or another `catch` inside it. */
function throwsIn(node) {
  if (ts.isThrowStatement(node)) return [node];
  if (ts.isFunctionLike(node) || ts.isCatchClause(node)) return [];
  const found = [];
  ts.forEachChild(node, (child) => void found.push(...throwsIn(child)));
  return found;
}

function findLostCauses(body, caught, file) {
  // Logged here with its text and stack: as a `cause` too, it would be logged twice.
  if (caught && new RegExp(`\\blogged(Error|Stack)\\(${caught}\\b`).test(body.getText())) return;
  for (const { expression } of throwsIn(body)) {
    for (const raised of valuesOf(expression)) {
      if (!losesWhatWasCaught(raised, caught)) continue;
      const name = file.textOf(raised.expression);
      file.hit(
        raised,
        caught
          ? `${name} without \`cause: ${caught}\``
          : `${name}, and what was caught has no name`,
      );
    }
  }
}

const isPromiseCatch = ({ expression, arguments: [handler] }) =>
  ts.isPropertyAccessExpression(expression) &&
  expression.name.text === 'catch' &&
  handler !== undefined &&
  (ts.isArrowFunction(handler) || ts.isFunctionExpression(handler));

export default {
  rule: 'apps/api/CONTRIBUTING.md#8. Errors',
  fix: 'Name what the `catch` caught and pass it on: `{ cause: error }`, or the second argument of a `backend-ddd` exception. If it must not travel (it quotes a secret, or a callee has logged it), say so on the line above: `// allow(lost-cause): <why>`.',
  excusable: true,
  reads: (path) => isBackend(path) && isProduction(path),
  on: {
    CatchClause(node, file) {
      findLostCauses(node.block, node.variableDeclaration?.name.getText(), file);
    },
    CallExpression(node, file) {
      if (!isPromiseCatch(node)) return;
      const [handler] = node.arguments;
      findLostCauses(handler.body, handler.parameters[0]?.name.getText(), file);
    },
  },
};
