/**
 * A setting that its schema gives a value, or stops the start without, is never
 * missing where it is read. A fallback typed there is a second default, which says
 * something else from the day that one of the two is changed. Beside a secret it is
 * worse: the app goes on with a made-up one, where it was to stop.
 */
import ts from 'typescript';
import { handsOn, isFallback } from '../support/comparisons.mjs';
import { isApi, isProduction } from '../support/paths.mjs';
import { isLookup, namespaces } from '../support/settings.mjs';
import { calledName, propertyOf } from '../support/statements.mjs';

const CONVERTS = /^(Number|String|parseInt|parseFloat)$/;

/** Whether something else stands in where a node is empty: `node ?? 1`, `(given ?? node) || 1`, `Number(node) || 1`. */
function hasFallback(node) {
  const { parent } = node;
  if (isFallback(parent) && parent.left === node) return true;
  const isConverted = ts.isCallExpression(parent) && CONVERTS.test(calledName(parent));
  return (isConverted || handsOn(parent, node)) && hasFallback(parent);
}

/** Whether a lookup is told what to answer where there is nothing. An object with `infer` is its options. */
const isGivenDefault = ({ arguments: [, second] }) =>
  second !== undefined && !propertyOf(second, 'infer');

export default {
  rule: '.agents/rules/api-config.md#Reading config in services — private getters, not inline lookups',
  fix: 'Read it with `getOrThrow`, as `hosts/commands/mint-pairing-token/mint-pairing-token.command-handler.ts` does. A default belongs in the schema, in `config/*.config.ts`.',
  reads: (path) => isApi(path) && isProduction(path),
  prepare: (tree, { parse }) => namespaces(tree, parse),
  on: {
    CallExpression(node, { facts, textOf, hit }) {
      if (!isLookup(node, textOf) || !(isGivenDefault(node) || hasFallback(node))) return;
      const [setting] = node.arguments;
      if (!setting || !ts.isStringLiteral(setting)) return;
      const [namespace, ...key] = setting.text.split('.');
      if (!facts.get(namespace)?.get(key.at(-1))?.isAlwaysThere) return;
      hit(node, `\`${setting.text}\` always has a value, and a second default is typed here`);
    },
  },
};
