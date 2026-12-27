/**
 * A client branches on a problem's `code`, and a catalog's error has one. Nest's
 * own exceptions do not, nor does the 403 of a guard that answers `false`.
 */
import ts from 'typescript';
import { isBackend, isProduction } from './support/paths.mjs';

/** Where `AppError` extends one of Nest's, to give it the code. */
const APP_ERROR = 'packages/backend/core/src/errors/app.error.ts';

/** Whether a name is an exception imported from Nest: `backend-ddd` has a `NotFoundException` too, with a code. */
function isFromNest(node, { source }) {
  return source.statements
    .filter(
      (line) => ts.isImportDeclaration(line) && line.moduleSpecifier.text === '@nestjs/common',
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

const methodAround = (node) => ts.findAncestor(node, ts.isMethodDeclaration)?.name.getText();

export default {
  rule: '.agents/rules/nestjs-architecture.md#Only `AppError` gets a code — never throw a bare Nest exception',
  fix: 'Throw a named class of the module’s catalog (`application/<module>-errors.factory.ts`), or `new AppError(OtherErrors.KEY)` for another module’s entry. A guard throws it too, instead of returning `false`.',
  reads: (path) => isBackend(path) && isProduction(path) && path !== APP_ERROR,
  on: {
    NewExpression: findNestException,
    ExpressionWithTypeArguments: findNestException,
    FalseKeyword(node, file) {
      if (!ts.isReturnStatement(node.parent) || methodAround(node) !== 'canActivate') return;
      file.hit(node, 'a guard that returns `false`: a 403 with no `code`');
    },
  },
};
