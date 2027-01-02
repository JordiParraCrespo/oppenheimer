/**
 * An event emitted in process is lost with the process: the write it announces
 * is kept and nobody hears of it. A job that a use case adds to a queue after its
 * write is lost the same way, and an email it sends by itself holds the request
 * up too. The outbox keeps the two together, and delivers again when a listener
 * throws.
 */
import ts from 'typescript';
import { isApi, isProduction } from '../support/paths.mjs';
import { calledName, callsOf, nodesUnder, ownMethod } from '../support/statements.mjs';

/** The relay, which is how a staged event reaches its listeners. */
const OUTBOX = 'apps/api/src/outbox/';

/** Where the mail queue's processor sends the emails. */
const MAIL_QUEUE = 'apps/api/src/queue/';

/** What a route runs. A listener may add a job: the outbox runs it again when that fails. */
const USE_CASE = /\/(commands|queries|application)\/(?!event-handlers\/)/;

/** What sends by itself, by the type a class is given it with, and where it may not be. */
const SENDERS = [
  [/\bEventEmitter2\b/, () => true, 'an emitter outside the outbox'],
  [/^EventBus\b/, () => true, "the event bus of Nest's CQRS, which is outside the outbox"],
  [/^Queue\b/, (path) => USE_CASE.test(path), 'a job added to a queue past the outbox'],
  [/^EmailService$/, (path) => !path.startsWith(MAIL_QUEUE), 'an email sent past the mail queue'],
];

function hitSender(node, file) {
  if (!node.type) return;
  for (const [type, isWrongIn, what] of SENDERS) {
    if (type.test(file.textOf(node.type)) && isWrongIn(file.path)) file.hit(node, what);
  }
}

/** `outbox.transaction` wakes the relay itself, after a commit that staged something and only then. */
function hitWake(node, file) {
  const isWake = /\boutbox\w*\.wake$/.test(file.textOf(node.expression));
  if (isWake) file.hit(node, 'the relay woken by hand, which `outbox.transaction` does');
}

/** `this.outbox.stageEvents(manager, events)`, and `stageTurn(manager, this.outbox, turn)`: a helper is handed the outbox to stage with it. */
const isStaging = (node) =>
  ts.isCallExpression(node) &&
  (/^stage(Events|Jobs?)$/.test(calledName(node)) ||
    node.arguments.some((given) => /^this\.\w*outbox\w*$/i.test(given.getText())));

/** A savepoint, `manager.transaction`, opens none: it is in the one around it. */
const OPENS_TRANSACTION = /^this\.[\w.]+\.transaction$/;
const OF_THE_OUTBOX = /^this\.\w*outbox\w*\./i;

/** What opened the transaction around a node, `this.outbox.transaction`; '' outside one. */
function openerAround({ parent }) {
  if (!parent) return '';
  const called = ts.isCallExpression(parent) ? parent.expression.getText().replace(/\s+/g, '') : '';
  return OPENS_TRANSACTION.test(called) ? called : openerAround(parent);
}

/** What is staged in another transaction than the outbox's waits for the relay's next poll: nobody wakes it. */
function hitStagedAsleep(node, file) {
  const opener = openerAround(node);
  if (callsOf(node)[0] !== node || !opener || OF_THE_OUTBOX.test(opener)) return;
  const { body } = ownMethod(node) ?? {};
  const stagesInMethod = () => nodesUnder(body, isStaging).some((own) => !openerAround(own));
  if (isStaging(node) || (body && stagesInMethod())) {
    file.hit(node, 'staged in a transaction that `outbox.transaction` did not open');
  }
}

function hitCall(node, file) {
  hitWake(node, file);
  hitStagedAsleep(node, file);
}

export default {
  rule: '.agents/rules/nestjs-architecture.md#Event-driven async processing (transactional outbox)',
  fix: 'Raise it in the entity with `addEvent(...)`, or have the repository stage it with `OutboxService.stageEvents(manager, events)` in the `outbox.transaction(…)` of the write it announces, which wakes the relay. A job is staged there too, with `stageJob(manager, { … })`, and an email is a job of the mail queue.',
  excusable: true,
  reads: (path) => isApi(path) && isProduction(path) && !path.startsWith(OUTBOX),
  on: { Parameter: hitSender, PropertyDeclaration: hitSender, CallExpression: hitCall },
};
