/**
 * The API asks the system what time it is instead of the `Clock` it is handed: a spec then has
 * to turn the timers of the whole process, and two steps of one request can get two answers.
 * What a rule in `domain/` works out from such an instant is `clock-in-domain`'s to report.
 */
import ts from 'typescript';
import { isAsked, readsTheClock } from '../support/clock.mjs';
import { isApi, isProduction, SEED } from '../support/paths.mjs';

/** Elapsed time inside the process, which no `Clock` measures. */
const isMonotonic = (node) => node.getText().startsWith('performance');

const isDomain = (path) => path.includes('/domain/');

function visit(node, file) {
  const isRead = readsTheClock(node) && !isMonotonic(node);
  if (isRead && !(isDomain(file.path) && isAsked(node)))
    file.hit(node, `\`${node.getText()}\` reads the system clock`);
}

/** `Date.now` handed on as a function, as in `now: () => number = Date.now`. */
function visitValue(node, file) {
  const isCalled = ts.isCallExpression(node.parent) && node.parent.expression === node;
  if (!isCalled && /^(Date|Time)\.now$/.test(node.getText()))
    file.hit(node, `\`${node.getText()}\` hands the system clock on`);
}

export default {
  rule: '.agents/rules/nestjs-architecture.md#Domain layer',
  fix: 'Inject `private readonly clock: Clock` from `@oppenheimer/backend-core`, read `this.clock.now()` once and hand that instant on, as create-api-token.command-handler.ts does. What is not injected (`domain/`, a function, a mapper) takes `now` as an argument.',
  excusable: true,
  reads: (path) => isApi(path) && isProduction(path) && path !== SEED,
  on: {
    NewExpression: visit,
    CallExpression: visit,
    PropertyAccessExpression: visitValue,
    ImportSpecifier(node, file) {
      const { text } = node.propertyName ?? node.name;
      if (text === 'systemClock') file.hit(node, '`systemClock` goes round the injected `Clock`');
    },
  },
};
