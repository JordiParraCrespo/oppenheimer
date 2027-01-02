/**
 * What the API answers is a Zod schema of `packages/api-contracts`, and its class in
 * `dtos/` is one line over it. A class with fields of its own is a second place that says
 * what the answer is, which nothing compares with the first.
 */
import ts from 'typescript';
import { isApi, isProduction } from '../support/paths.mjs';

/** `class X extends createZodDto(xSchema) {}`. */
function isOverSchema(node) {
  return node.heritageClauses?.some(({ types }) =>
    types.some(
      ({ expression }) =>
        ts.isCallExpression(expression) && expression.expression.getText() === 'createZodDto',
    ),
  );
}

export default {
  rule: '.agents/rules/api-config.md#Responses',
  fix:
    'Write the schema in `packages/api-contracts/src/<module>/`, and here ' +
    '`export class XResponseDto extends createZodDto(xResponseSchema) {}`, as ' +
    '`apps/api/src/projects/dtos/project.response.dto.ts` does.',
  reads: (path) => isApi(path) && isProduction(path) && path.endsWith('.response.dto.ts'),
  on: {
    ClassDeclaration(node, file) {
      if (isOverSchema(node) && node.members.length === 0) return;
      file.hit(node.name ?? node, `${node.name?.text ?? 'this class'} is written by hand`);
    },
  },
};
