/**
 * An answer made of all that an entity holds: a field that the entity gains later is then sent too,
 * the digest of a secret among them, and nobody decided that.
 */
import ts from 'typescript';
import { isApi, isProduction } from '../support/paths.mjs';

/** What hands out all of an entity's fields at once. */
const HANDS_OUT_ALL = ['getProps', 'toObject'];

export default {
  rule: '.agents/rules/nestjs-architecture.md#Mapper',
  fix: 'Name each field that the answer has, `dto.name = entity.name`, as `toResponse` in `apps/api/src/projects/dtos/project-response.mapper.ts` does. An entity has a getter for each.',
  reads: (path) => isApi(path) && isProduction(path) && path.includes('/dtos/'),
  on: {
    CallExpression(node, file) {
      const { expression: callee } = node;
      if (!ts.isPropertyAccessExpression(callee)) return;
      if (HANDS_OUT_ALL.includes(callee.name.text)) file.hit(node, `\`${file.textOf(node)}\``);
    },
  },
};
