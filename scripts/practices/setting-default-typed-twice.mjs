/**
 * A setting that its schema gives a value, or stops the start without, is never
 * missing where it is read. A fallback typed there is a second default, which says
 * something else from the day that one of the two is changed. Beside a secret it is
 * worse: the app goes on with a made-up one, where it was to stop.
 */
import ts from 'typescript';
import { isApi, isProduction } from './support/paths.mjs';
import { isLookup, namespaces } from './support/settings.mjs';
import { calledName } from './support/statements.mjs';

const { SyntaxKind } = ts;
const FALLS_BACK = [SyntaxKind.QuestionQuestionToken, SyntaxKind.BarBarToken];

export default {
  rule: '.agents/rules/api-config.md#Reading config in services — private getters, not inline lookups',
  fix: 'Read it with `getOrThrow`, as `hosts/commands/mint-pairing-token/mint-pairing-token.command-handler.ts` does. A default belongs in the schema, in `config/*.config.ts`.',
  reads: (path) => isApi(path) && isProduction(path),
  prepare: (tree, { parse }) => namespaces(tree, parse),
  on: {
    BinaryExpression({ left, operatorToken }, { facts, textOf, hit }) {
      if (!FALLS_BACK.includes(operatorToken.kind) || !ts.isCallExpression(left)) return;
      if (!isLookup(left, textOf) || calledName(left) !== 'get') return;
      const [setting] = left.arguments;
      if (!setting || !ts.isStringLiteral(setting)) return;
      const [namespace, ...key] = setting.text.split('.');
      if (!facts.get(namespace)?.get(key.at(-1))?.isAlwaysThere) return;
      hit(left, `\`${setting.text}\` always has a value, and a second default is typed here`);
    },
  },
};
