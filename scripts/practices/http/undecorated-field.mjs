/**
 * The document of the API holds only the fields that a decorator names. One with none is answered
 * all the same, and no client that is generated from the document knows of it.
 */
import ts from 'typescript';
import { decoratorCalls } from '../support/decorators.mjs';
import { isApi, isProduction } from '../support/paths.mjs';
import { calledName } from '../support/statements.mjs';

/** `static readonly kind = 'user'` is the class's own, and no part of an answer. */
const isStatic = (node) => (ts.getCombinedModifierFlags(node) & ts.ModifierFlags.Static) !== 0;

export default {
  rule: '.agents/rules/api-config.md#Swagger decorators required',
  fix: 'Answer a schema of `packages/api-contracts`, which names every field, as `apps/api/src/projects/dtos/project.response.dto.ts` does; in a class that is not one yet, give the field `@ApiProperty`, or `@ApiPropertyOptional` where it can be left out. Then run `pnpm generate:api-client`.',
  reads: (path) => isApi(path) && isProduction(path) && path.endsWith('.dto.ts'),
  on: {
    PropertyDeclaration(node, file) {
      const isNamed = decoratorCalls(node).some((call) => calledName(call).startsWith('Api'));
      if (isNamed || isStatic(node)) return;
      file.hit(node.name, `${node.name.getText()} has no \`@ApiProperty\``);
    },
  },
};
