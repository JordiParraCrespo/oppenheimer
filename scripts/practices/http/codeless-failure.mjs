/**
 * A client branches on a problem's `code`, and a catalog's error has one. Nest's
 * own exceptions do not, nor does the 403 of a guard that answers `false`, nor a
 * failure written on the response by hand.
 */
import ts from 'typescript';
import { withoutCasts } from '../support/casts.mjs';
import { isBackend, isProduction } from '../support/paths.mjs';
import { calledName } from '../support/statements.mjs';
import { STATUSES } from '../support/statuses.mjs';

/** Where `AppError` extends one of Nest's, to give it the code. */
const APP_ERROR = 'packages/backend/core/src/errors/app.error.ts';

/** What answers a client in a module. A probe answers a machine, which reads the status alone. */
const ANSWERS = /\.(http\.controller|guard|interceptor)\.ts$/;

/** Whether a name is an exception imported from Nest: `backend-ddd` has a `NotFoundException` too, with a code. */
function isFromNest(node, { source }) {
  return source.statements
    .filter(
      (line) => ts.isImportDeclaration(line) && line.moduleSpecifier.text.startsWith('@nestjs/'),
    )
    .flatMap(({ importClause }) => importClause?.namedBindings?.elements ?? [])
    .some(({ name, propertyName }) => {
      const exported = (propertyName ?? name).text;
      return name.text === node.getText() && exported.endsWith('Exception');
    });
}

function findNestException(node, file) {
  if (!isFromNest(node.expression, file)) return;
  file.hit(node, `Nest’s ${file.textOf(node.expression)}, which has no \`code\``);
}

/** Whether a guard lets the request in, or answers what the guard it extends answered. */
function letsIn(answer) {
  const given = withoutCasts(answer);
  if (ts.isAwaitExpression(given)) return letsIn(given.expression);
  if (ts.isCallExpression(given)) return calledName(given) === 'canActivate';
  return given.kind === ts.SyntaxKind.TrueKeyword;
}

export default {
  rule: '.agents/rules/nestjs-architecture.md#Only `AppError` gets a code — never throw a bare Nest exception',
  fix: 'Throw a named class of the module’s catalog (`application/<module>-errors.factory.ts`), or `new AppError(OtherErrors.KEY)` for another module’s entry. A guard throws it too, instead of returning `false`.',
  reads: (path) => isBackend(path) && isProduction(path) && path !== APP_ERROR,
  on: {
    NewExpression: findNestException,
    ExpressionWithTypeArguments: findNestException,
    ReturnStatement(node, file) {
      const { expression: answer } = node;
      const isGuards = ts.findAncestor(node, ts.isFunctionLike)?.name?.getText() === 'canActivate';
      if (!isGuards || !answer || letsIn(answer)) return;
      file.hit(
        node,
        `a guard that returns \`${file.textOf(answer)}\`: \`false\` is a 403 with no \`code\``,
      );
    },
    CallExpression(node, file) {
      const [status] = node.arguments;
      if (!status || !ANSWERS.test(file.path)) return;
      const isFailure = STATUSES.get(file.textOf(status)) >= 400;
      if (!isFailure || !['status', 'sendStatus'].includes(calledName(node))) return;
      file.hit(node, `a ${file.textOf(status)} written by hand, with no \`code\``);
    },
  },
};
