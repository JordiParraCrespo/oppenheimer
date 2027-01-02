/**
 * Nest calls a listener by the name in its decorator and compares that with
 * nothing. One that takes another event compiles, reads fields its payload does
 * not have, and the event it was written for has no listener. Its spec calls the
 * method, so it passes.
 */
import ts from 'typescript';
import { nodesUnder } from '../support/statements.mjs';

const LISTENERS = /^apps\/api\/src\/.*\.domain-event-handler\.ts$/;
const EVENT = /^\w+DomainEvent$/;

const namesUnder = (node) => nodesUnder(node, ts.isIdentifier).map(({ text }) => text);

/** The events a parameter's type names, itself or through a `type` of its own file. */
function eventsNamed(type, { statements }) {
  const names = namesUnder(type);
  const aliases = statements.filter(
    (node) => ts.isTypeAliasDeclaration(node) && names.includes(node.name.text),
  );
  const all = [...names, ...aliases.flatMap((alias) => namesUnder(alias.type))];
  return [...new Set(all.filter((name) => EVENT.test(name)))];
}

/** `X` of `@OnEvent(X.name, …)`; undefined for any other decorator. */
const heardBy = (decorator) => decorator.getText().match(/^@OnEvent\(\s*(\w+)\.name\b/)?.[1];

/** A step the listener calls itself, which Nest never does. */
const isPrivate = (method) =>
  Boolean(ts.getCombinedModifierFlags(method) & ts.ModifierFlags.NonPublicAccessibilityModifier);

export default {
  rule: '.agents/rules/nestjs-architecture.md#Event-driven async processing (transactional outbox)',
  fix: 'Name in `@OnEvent` the event the method takes, one decorator for each, as `apps/api/src/workspace-events/application/event-handlers/session-changes.domain-event-handler.ts` does with three. A step the listener calls itself is `private`.',
  reads: (path) => LISTENERS.test(path),
  on: {
    MethodDeclaration(method, { source, hit }) {
      const taken = method.parameters.flatMap(({ type }) =>
        type ? eventsNamed(type, source) : [],
      );
      if (taken.length === 0) return;
      const decorators = (ts.getDecorators(method) ?? []).filter(heardBy);
      const stranger = decorators.find((decorator) => !taken.includes(heardBy(decorator)));
      if (stranger) {
        hit(stranger, `listens for \`${heardBy(stranger)}\` and takes \`${taken.join(' | ')}\``);
        return;
      }
      const heard = decorators.map(heardBy);
      const unheard = taken.find((event) => !heard.includes(event));
      if (unheard && !isPrivate(method)) {
        hit(method.name, `takes \`${unheard}\`, and no \`@OnEvent\` names it`);
      }
    },
  },
};
