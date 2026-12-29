/**
 * The document of the API holds only the fields that a decorator names. One with none is answered
 * all the same, and no client that is generated from the document knows of it.
 */
import { decoratorCalls } from './support/decorators.mjs';
import { isApi, isProduction } from './support/paths.mjs';
import { calledName } from './support/statements.mjs';

export default {
  rule: '.agents/rules/api-config.md#Swagger decorators required',
  fix: 'Give the field `@ApiProperty`, or `@ApiPropertyOptional` where it can be left out, as `apps/api/src/projects/dtos/project.response.dto.ts` does, and run `pnpm generate:api-client`.',
  reads: (path) => isApi(path) && isProduction(path) && path.endsWith('.dto.ts'),
  on: {
    PropertyDeclaration(node, file) {
      if (decoratorCalls(node).some((call) => calledName(call).startsWith('Api'))) return;
      file.hit(node.name, `${node.name.getText()} has no \`@ApiProperty\``);
    },
  },
};
