/**
 * A processor is a queue's controller: it reads the job and dispatches a
 * command. One that walks the rows itself, or calls the repository, is a use case
 * only that queue can run, and where one bad row stops the rest nobody looks for it.
 */
import ts from 'typescript';
import { isApi, isProduction } from '../support/paths.mjs';

const EACH = /\.(map|forEach|flatMap|reduce)$/;

/** A loop, or `rows.map(async (row) => …)`, which is one that `Promise.all` runs. */
const isLoop = (node, file) =>
  ts.isIterationStatement(node, false) ||
  (ts.isCallExpression(node) && EACH.test(file.textOf(node.expression)));

const awaits = (node) =>
  ts.isAwaitExpression(node) ||
  Boolean(node.awaitModifier) ||
  Boolean(ts.forEachChild(node, (child) => awaits(child) || undefined));

const isInLoop = (node, file) =>
  Boolean(node.parent) && (isLoop(node.parent, file) || isInLoop(node.parent, file));

/** The outermost loop alone: the ones inside it are the same work. */
function hitLoop(node, file) {
  if (!isLoop(node, file) || !awaits(node) || isInLoop(node, file)) return;
  file.hit(node, 'a processor that works through the rows itself');
}

/** `this.runs.restageStalled(…)`, where `runs` was declared a `…RepositoryPort`. */
function callsRepository(node, file) {
  const held = file.textOf(node.expression).match(/^this\.(\w+)\.\w+$/)?.[1];
  return held !== undefined && new RegExp(`\\b${held}: \\w+RepositoryPort\\b`).test(file.text);
}

const isPurge = (node, file) =>
  ts.isCallExpression(node) && file.textOf(node.expression) === 'purgeInBatches';

function hitCall(node, file) {
  hitLoop(node, file);
  if (!callsRepository(node, file) || isInLoop(node, file)) return;
  if (ts.findAncestor(node, (around) => isPurge(around, file))) return;
  file.hit(node, 'a processor that calls the repository itself');
}

export default {
  rule: '.agents/rules/nestjs-architecture.md#Event-driven async processing (transactional outbox)',
  fix: 'Move the loop or the call into a command handler and dispatch that command, as `mail/infrastructure/mail-minute.processor.ts` does. A purge by age alone calls `purgeInBatches`.',
  reads: (path) => isApi(path) && isProduction(path) && path.endsWith('.processor.ts'),
  on: {
    ForStatement: hitLoop,
    ForInStatement: hitLoop,
    ForOfStatement: hitLoop,
    WhileStatement: hitLoop,
    DoStatement: hitLoop,
    CallExpression: hitCall,
  },
};
