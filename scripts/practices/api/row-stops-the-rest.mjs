/**
 * A row that fails every time must not keep the rows after it waiting. A
 * listener, a processor and a sweep try them all, and then throw the first
 * failure, so the next delivery repeats only what is still owed.
 */
import ts from 'typescript';
import { handlerOf, importedPaths } from '../support/imports.mjs';
import { isApi, isProduction } from '../support/paths.mjs';
import { managersAround, nodesUnder } from '../support/statements.mjs';

const WORKER = /\.(domain-event-handler|processor)\.ts$/;
const HANDLER = /\.command-handler\.ts$/;
const CATCHES = /\bcatch\s*[({]|\.allSettled\(/;

/** The handlers of what a processor sends on a schedule. */
function sweeps(tree, parse) {
  const scheduled = tree
    .list('apps/api/src')
    .filter((path) => path.endsWith('.processor.ts'))
    .map((path) => parse(path, tree.read(path) ?? ''))
    .filter(({ text }) => text.includes('upsertJobScheduler('));
  return new Set(scheduled.flatMap((source) => [...importedPaths(source).values()].map(handlerOf)));
}

/** Whether each pass of a loop waits for something itself: not in a loop inside it, nor in a function it hands on. */
function waits(loop) {
  const passOf = (node) =>
    ts.findAncestor(
      node,
      (at) =>
        ts.isFunctionLike(at) || (ts.isForOfStatement(at.parent) && at === at.parent.statement),
    );
  return nodesUnder(loop.statement, ts.isAwaitExpression).some(
    (node) => passOf(node) === loop.statement,
  );
}

/** Whether a row's failure is caught: in the loop, or in the method of the class that takes the row. */
function isIsolated(loop) {
  const methods = ts.findAncestor(loop, ts.isClassLike)?.members ?? [];
  const taking = methods.filter(({ name }) => loop.getText().includes(`this.${name?.getText()}(`));
  return [loop, ...taking].some((node) => CATCHES.test(node.getText()));
}

/** Whether the rows are written in one transaction, and so stand or fall together. */
function isOneTransaction(loop) {
  const managers = ['manager', ...managersAround(loop)];
  return nodesUnder(loop, ts.isIdentifier).some(({ text }) => managers.includes(text));
}

export default {
  rule: 'apps/api/CONTRIBUTING.md#6. Events and jobs',
  fix: 'Put a `try` around what one row waits for, keep its failure, and throw the first one after the loop, as `apps/api/src/automations/application/event-handlers/host-unpaired.domain-event-handler.ts` does. If a row must not go when the one before it failed, say why on the line above: `// allow(row-stops-the-rest): <why>`.',
  excusable: true,
  reads: (path) => isApi(path) && isProduction(path) && (WORKER.test(path) || HANDLER.test(path)),
  prepare: (tree, { parse }) => sweeps(tree, parse),
  on: {
    ForOfStatement(loop, file) {
      if (HANDLER.test(file.path) && !file.facts.has(file.path)) return;
      if (!waits(loop) || isIsolated(loop) || isOneTransaction(loop)) return;
      const row = loop.initializer.declarations?.[0].name.getText() ?? 'row';
      file.hit(loop, `one \`${row}\` that fails stops the rest`);
    },
  },
};
