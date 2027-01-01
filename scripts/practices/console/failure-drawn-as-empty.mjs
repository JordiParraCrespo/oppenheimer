/**
 * A read that falls back to an empty answer (`data: hosts = []`, `hosts.data ?? []`)
 * where nothing asks whether it failed. The screen then says "no hosts yet" to
 * somebody who has ten, and offers nothing to press.
 */
import ts from 'typescript';
import { isFallback } from '../support/comparisons.mjs';
import { isClient, isProduction } from '../support/paths.mjs';
import { calledName, nodesUnder } from '../support/statements.mjs';

const HOOK = /^use[A-Z]/;
/** Not `isRefetchError`, which is false while there is no data, so for a first failure. */
const SAYS_IT_FAILED = /^(isError|error|status|isLoadingError|failureReason|failed\w*)$/;
/** `null` is no answer, and says so; a name that is missing leaves a gap, not a sentence. */
const EMPTY = /^(\[\]|\{\}|0)$/;

const isEmpty = (node) => node !== undefined && EMPTY.test(node.getText());
const keyOf = ({ propertyName, name }) => (propertyName ?? name).getText();

/** The scope a hook's answer is in: the component, or the hook it is called from. */
const scopeOf = (node) => ts.findAncestor(node, ts.isFunctionLike) ?? node.getSourceFile();

/** `hosts ?? []` and `hosts?.length || 0`; `counts.open ?? 0` reads an answer that is there. */
const fallbacksOf = (answer, scope) =>
  nodesUnder(scope, isFallback).filter(({ left, right }) => {
    const text = left.getText();
    return isEmpty(right) && (text === answer || text.startsWith(`${answer}?.`));
  });

/** `const { data: hosts = [] } = useHosts()`, or the same with `hosts ?? []` further down. */
function fallbacksOfParts({ elements }, scope) {
  if (elements.some((part) => part.dotDotDotToken || SAYS_IT_FAILED.test(keyOf(part)))) return [];
  const data = elements.find((part) => keyOf(part) === 'data');
  if (!data || !ts.isIdentifier(data.name)) return [];
  return isEmpty(data.initializer) ? [data] : fallbacksOf(data.name.text, scope);
}

/** `hosts.data ?? []`, unless `hosts` is asked how it went, or handed whole to what draws that. */
function fallbacksOfWhole(name, scope) {
  const uses = nodesUnder(scope, ts.isIdentifier).filter(
    (node) => node.text === name.text && node !== name && node.parent.name !== node,
  );
  const isAsked = uses.some(({ parent }) => {
    if (!ts.isPropertyAccessExpression(parent)) return true;
    return SAYS_IT_FAILED.test(parent.name.text);
  });
  return isAsked ? [] : fallbacksOf(`${name.text}.data`, scope);
}

function fallbacksIn({ name, initializer }, scope) {
  const isRead = initializer && ts.isCallExpression(initializer);
  if (!isRead || !HOOK.test(calledName(initializer) ?? '')) return [];
  if (ts.isObjectBindingPattern(name)) return fallbacksOfParts(name, scope);
  return ts.isIdentifier(name) ? fallbacksOfWhole(name, scope) : [];
}

export default {
  rule: '.agents/rules/client-state.md#A failure never looks like an answer',
  fix: 'Draw the read through `QueryState` (`RecordState` on the phone), or take its `error` too and say that it could not be read, as apps/web/src/projects/dialogs/project/project-editor/project-host-chips.tsx does with `ErrorAlert`. Where an answer that is missing changes nothing on the screen, the excuse says which part of the screen goes without it.',
  excusable: true,
  reads: (path) => isProduction(path) && isClient(path),
  on: {
    VariableDeclaration(node, file) {
      for (const fallback of fallbacksIn(node, scopeOf(node)))
        file.hit(fallback, `a failure reads as empty: ${file.textOf(fallback)}`);
    },
  },
};
