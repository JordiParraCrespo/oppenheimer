/**
 * Work that repeats is one job scheduler in Redis, however many replicas run. A
 * timer that a provider keeps runs in each of them and is lost with the process:
 * right for a replica's own keepalive or refresh, and the comment beside it says so.
 */
import ts from 'typescript';
import { isApi, isProduction } from '../support/paths.mjs';
import { calledName } from '../support/statements.mjs';

/** The packages that repeat work inside the process: `@Cron`, `@Interval`, `cron.schedule`. */
const IN_PROCESS = /^(@nestjs\/schedule|cron|node-cron|node-schedule)$/;

/** Where Nest starts a provider. */
const BOOT = /^(constructor|onModuleInit|onApplicationBootstrap)$/;

const setterOf = (timer) => ts.findAncestor(timer, ts.isFunctionLike);
const memberOf = (node) =>
  ts.findAncestor(node, ({ parent }) => parent !== undefined && ts.isClassLike(parent));

/** Whether the function that sets a timer has it in a name of its own, to clear with what it serves. */
function isHeldLocally(timer) {
  const holder = ts.findAncestor(
    timer,
    (at) => ts.isVariableDeclaration(at) || ts.isBinaryExpression(at) || ts.isFunctionLike(at),
  );
  return (
    ts.isVariableDeclaration(holder) || (holder.left !== undefined && ts.isIdentifier(holder.left))
  );
}

/** Whether a timer lasts as long as the process, and not as long as a connection, a stream or a call. */
function lastsWithProcess(timer) {
  const member = memberOf(timer);
  // A class Nest does not make is made for each connection.
  if (member && !ts.getDecorators(member.parent)) return false;
  const setter = setterOf(timer);
  if (!setter) return true;
  const isAtBoot = setter === member && BOOT.test(member.name?.getText() ?? 'constructor');
  return isAtBoot || !isHeldLocally(timer);
}

/** Whether a timeout leads back to the function that set it: at once, or by a method it runs. */
function comesBack(timer) {
  const setter = setterOf(timer);
  const name = (setter?.name ?? setter?.parent.name)?.getText();
  if (!name) return false;
  const runs = timer.arguments[0]?.getText().match(/\w+/g) ?? [];
  const members = memberOf(timer)?.parent.members ?? [];
  const setsAgain = (member) => member.body?.getText().includes(`this.${name}(`);
  return (
    runs.includes(name) || members.some((m) => runs.includes(m.name?.getText()) && setsAgain(m))
  );
}

function isScheduledAtBoot(call) {
  const member = memberOf(call);
  const decorators = (member && ts.getDecorators(member.parent)) ?? [];
  const isProcessor = decorators.some((decorator) => decorator.getText().startsWith('@Processor('));
  return isProcessor && member.name?.getText() === 'onApplicationBootstrap';
}

export default {
  rule: '.agents/rules/nestjs-architecture.md#Event-driven async processing (transactional outbox)',
  fix: 'Call `upsertJobScheduler` in a processor’s `onApplicationBootstrap`, as `outbox/infrastructure/outbox-retention.processor.ts` does. If this replica only refreshes its own memory or keeps its own connection, say so on the line above: `// allow(recurring-work): <why>`.',
  excusable: true,
  reads: (path) => isApi(path) && isProduction(path),
  on: {
    ImportDeclaration(node, file) {
      const from = node.moduleSpecifier.text;
      if (IN_PROCESS.test(from)) file.hit(node, `\`${from}\` repeats work in every replica`);
    },
    PropertyAssignment(node, file) {
      const isRepeat =
        node.name.getText() === 'repeat' &&
        /\b(every|pattern|cron)\b/.test(node.initializer.getText());
      if (isRepeat) file.hit(node, 'a job that repeats by its own option');
    },
    CallExpression(node, file) {
      const name = calledName(node);
      if (name === 'upsertJobScheduler' && !isScheduledAtBoot(node)) {
        file.hit(node, 'a scheduler set outside a processor’s `onApplicationBootstrap`');
      }
      const repeats = name === 'setInterval' || (name === 'setTimeout' && comesBack(node));
      if (repeats && lastsWithProcess(node)) {
        file.hit(node, `a \`${name}\` that repeats for as long as the process runs`);
      }
    },
  },
};
