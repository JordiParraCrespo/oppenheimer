/**
 * A query runs again whenever a screen refetches, retries or prefetches. One
 * that writes changes a row because somebody looked at it.
 */
import ts from 'typescript';
import { isApi, isProduction } from '../support/paths.mjs';

/** What only a use case that changes something has a need for. */
const WRITER = /^(CommandBus|EventEmitter2|OutboxService|Queue)\b/;
/** Not a cache, which reading fills, nor a factory, which stores nothing. */
const KEEPS_ROWS = /^(?!.*Cache).*(Port|Repository|Resolver|Service)$/;
const WRITE =
  /^(save|insert|update|upsert|delete|remove|append|archive|restore|revoke|mark|record|claim|stage|enqueue|purge|fill)([A-Z]|$)/;
/**
 * How our repositories say the rest. On any other port `set` may be a cache's and `subscribe` a
 * stream's, and `sync` is left out here too: `syncStates` reads the states of a sync.
 */
const REPOSITORY_WRITE =
  /^(acknowledge|add|apply|assign|attach|cancel|clear|close|collect|confirm|create|defer|detach|drop|edit|end|erase|finish|fire|forget|move|pause|pin|provision|prune|publish|put|receive|reconcile|redeem|release|remember|reopen|replace|reserve|restage|retire|revise|set|settle|start|subscribe|take|touch|undo|unpin|unsubscribe|unwatch|write)([A-Z]|$)/;

const isWrite = (method, type) =>
  WRITE.test(method) || (type.endsWith('RepositoryPort') && REPOSITORY_WRITE.test(method));

/** The type the constructor gives `this.<member>`. */
function typeOfMember(member, file) {
  const injected = file.source.statements
    .filter(ts.isClassDeclaration)
    .flatMap(({ members }) => members.filter(ts.isConstructorDeclaration))
    .flatMap(({ parameters }) => [...parameters])
    .find(({ name }) => file.textOf(name) === member);
  return injected?.type ? file.textOf(injected.type) : '';
}

export default {
  rule: '.agents/rules/nestjs-architecture.md#CQRS command/query handlers',
  fix: 'Answer what is stored, and leave the write to a command: the controller dispatches it, or a processor does on its own time.',
  reads: (path) => isApi(path) && isProduction(path) && path.endsWith('.query-handler.ts'),
  on: {
    Parameter(node, file) {
      const type = node.type ? file.textOf(node.type) : '';
      if (WRITER.test(type)) file.hit(node, `a query that is given a ${type}`);
    },
    CallExpression(node, file) {
      const [, member, method] = file.textOf(node.expression).match(/^this\.(\w+)\.(\w+)$/) ?? [];
      if (!member) return;
      const type = typeOfMember(member, file);
      if (!KEEPS_ROWS.test(type) || !isWrite(method, type)) return;
      file.hit(node, `a query that writes: ${member}.${method}`);
    },
  },
};
