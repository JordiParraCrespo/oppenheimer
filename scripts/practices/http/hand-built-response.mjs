/**
 * A response written out in a controller or a handler is a second place that
 * knows its shape: a field added in the mapper is missing from it, and a test of
 * the mapper does not see it.
 */
import ts from 'typescript';
import { answersOf, classSaid } from '../support/decorators.mjs';
import { importedPaths } from '../support/imports.mjs';
import { isApi, isProduction } from '../support/paths.mjs';
import { nodesUnder } from '../support/statements.mjs';

/** One field alone wraps an answer, `{ accounts }`, and copies nothing. */
const FIELDS_MIN = 2;

/** A probe answers for the process and has no module, so no mapper either. */
const MAY_BUILD = /\.mapper\.ts$|\.dto\.ts$|\/probes\//;

const isPassedOn = (node) =>
  ts.isParenthesizedExpression(node) ||
  ts.isConditionalExpression(node) ||
  ts.isBinaryExpression(node) ||
  ts.isAsExpression(node) ||
  ts.isSatisfiesExpression(node);

/** `RunResponseDto`, from `Promise<RunResponseDto[] | null>`. */
const nameOf = (type) =>
  type
    .getText()
    .replace(/\b(Promise<|Option<|readonly )/g, '')
    .match(/^\w+/)?.[0];

/** What a function answers: the type it declares, or else, for a route, the one it is described with. */
const answerOf = (answering) =>
  answering.type ? nameOf(answering.type) : answersOf(answering).map(classSaid).find(Boolean);

/** Whether a function answers a constant of its own by its name: `const page = { … }; return page;`. */
const returnsIt = (answering, { name }) =>
  nodesUnder(answering, ts.isReturnStatement).some(
    (answer) =>
      answer.expression?.getText() === name.getText() &&
      ts.findAncestor(answer, ts.isFunctionLike) === answering,
  );

/**
 * The class declared for what an expression becomes: a variable's, or that of the
 * function that answers it. A callback with none answers for the call it is
 * given to: `return rows.map((row) => ({ … }))`.
 */
function declaredFor(node) {
  const { parent } = node;
  if (isPassedOn(parent)) return declaredFor(parent);
  const answering = ts.findAncestor(parent, ts.isFunctionLike);
  if (ts.isVariableDeclaration(parent)) {
    if (parent.type) return nameOf(parent.type);
    if (!answering || !returnsIt(answering, parent)) return undefined;
  } else if (!ts.isReturnStatement(parent) && !ts.isArrowFunction(parent)) return undefined;
  const isCallback = !answering.type && ts.isCallExpression(answering.parent);
  return isCallback ? declaredFor(answering.parent) : answerOf(answering);
}

export default {
  rule: 'apps/api/CONTRIBUTING.md#7. DTOs and mappers',
  fix: 'Give the module’s mapper a method that returns it, and answer with that: `toResponse` for one, `toPageResponse` for a page with its `meta`, as `apps/api/src/projects/dtos/project-response.mapper.ts` has them.',
  reads: (path) => isApi(path) && isProduction(path) && !MAY_BUILD.test(path),
  file(file) {
    const imported = importedPaths(file.source);
    for (const literal of nodesUnder(file.source, ts.isObjectLiteralExpression)) {
      const name = literal.properties.length >= FIELDS_MIN && declaredFor(literal);
      if (imported.get(name)?.includes('/dtos/')) file.hit(literal, `\`${name}\` written out here`);
    }
  },
};
