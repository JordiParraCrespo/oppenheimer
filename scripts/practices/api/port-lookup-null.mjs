/**
 * `null` from a lookup is one more value to forget. An `Option` has to be
 * opened, so the caller says what a missing row means where it is missing.
 */
import ts from 'typescript';
import { isApi } from '../support/paths.mjs';
import { isNullish } from '../support/types.mjs';

const LOOKUP = /^(find|get|load|read|lookup)([A-Z]|$)/;

/** Whether a type is `Promise<T | null>` itself, and not a row with a null in it. */
function answersNothing(type) {
  const [answer] = type && ts.isTypeReferenceNode(type) ? (type.typeArguments ?? []) : [];
  return Boolean(answer) && ts.isUnionTypeNode(answer) && answer.types.some(isNullish);
}

export default {
  rule: '.agents/rules/nestjs-architecture.md#Repository ports & adapters',
  fix: 'Answer `Promise<Option<T>>` (`oxide.ts`), as `projects/database/project.repository.port.ts` does, and let the handler open it.',
  reads: (path) => isApi(path) && path.endsWith('.repository.port.ts'),
  on: {
    MethodSignature(node, file) {
      const name = file.textOf(node.name);
      if (!LOOKUP.test(name) || !answersNothing(node.type)) return;
      file.hit(node, `${name} answers ${file.textOf(node.type)}`);
    },
  },
};
