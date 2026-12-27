/**
 * An event emitted in process is lost with the process: the write it announces
 * is kept and nobody hears of it. The outbox keeps the two together, and
 * delivers again when a listener throws.
 */
import { isApi, isProduction } from './support/paths.mjs';

/** The relay, which is how a staged event reaches its listeners. */
const OUTBOX = 'apps/api/src/outbox/';

function hitEmitter(node, file) {
  if (node.type && /\bEventEmitter2\b/.test(file.textOf(node.type))) {
    file.hit(node, 'an emitter outside the outbox');
  }
}

export default {
  rule: '.agents/rules/nestjs-architecture.md#Event-driven async processing (transactional outbox)',
  fix: 'Raise it in the entity with `addEvent(...)`, or have the repository stage it with `OutboxService.stageEvents(manager, events)` in the transaction of the write it announces.',
  excusable: true,
  reads: (path) => isApi(path) && isProduction(path) && !path.startsWith(OUTBOX),
  on: { Parameter: hitEmitter, PropertyDeclaration: hitEmitter },
};
