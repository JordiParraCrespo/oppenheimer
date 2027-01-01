/**
 * BullMQ keeps a hold only for a worker that has a `limiter`. Without one the
 * worker that asked for it waits, and every other goes on taking jobs, the one
 * just put back included, from a vendor that asked for a pause.
 */
import ts from 'typescript';
import { isApi, isProduction } from '../support/paths.mjs';
import { calledName, nodesUnder } from '../support/statements.mjs';

const HOLDS = /^(rateLimit|RateLimitError)$/;

const holdsItsQueue = (processor) =>
  nodesUnder(processor, ts.isCallExpression).some((call) => HOLDS.test(calledName(call)));

/** Whether the options say everything in place, and no `limiter` is in it. */
function leavesOutLimiter([, options]) {
  if (!options) return true;
  if (!ts.isObjectLiteralExpression(options)) return false;
  const names = options.properties.map(({ name }) => name?.getText());
  return !names.includes('limiter') && !names.includes(undefined);
}

export default {
  rule: '.agents/rules/integrations.md#Outside the API',
  fix: 'Give the `@Processor` a `limiter` set high enough never to delay ordinary work, `{ limiter: { max, duration: 1_000 } }`, as `apps/api/src/queue/infrastructure/email.processor.ts` does.',
  reads: (path) => isApi(path) && isProduction(path) && path.endsWith('.processor.ts'),
  on: {
    Decorator({ expression: call, parent }, file) {
      if (!ts.isCallExpression(call) || calledName(call) !== 'Processor') return;
      if (leavesOutLimiter(call.arguments) && holdsItsQueue(parent)) {
        file.hit(call, 'a worker that holds its queue and has no `limiter`');
      }
    },
  },
};
