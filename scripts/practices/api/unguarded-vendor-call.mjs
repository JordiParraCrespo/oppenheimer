/**
 * A vendor counts our calls, and may stall or cut its answer short. What holds a
 * call to that is written once: the budget and the pauses in `UpstreamLimiter`,
 * the deadline and the size in `fetchUpstream`, and the transport specs, which
 * run every gateway against a vendor that misbehaves.
 */
import ts from 'typescript';
import { importedPaths } from '../support/imports.mjs';
import { isApi, isBackend, isProduction } from '../support/paths.mjs';
import { calledName, functionAround } from '../support/statements.mjs';

/**
 * `fetchUpstream` itself, and two packages that do without it: `llm` depends on
 * nothing of ours and keeps the same deadline and cap by itself, and in `agents`
 * an answer is a stream, read as it comes.
 */
const SENDS_ITSELF =
  /^packages\/backend\/(core\/src\/upstream\/upstream-fetch\.ts$|llm\/|agents\/)/;

const HTTP_CLIENT = /^(axios|got|ky|node-fetch|undici|@nestjs\/axios)$/;

const TRANSPORT_SPECS = [
  'apps/api/src/__tests__/upstream-transport.spec.ts',
  'apps/api/src/voice/infrastructure/__tests__/speech-transport.spec.ts',
];

/** What the transport specs run: the gateways they import, and the files those send through. */
function provenFiles(tree, parse) {
  const importsOf = (path) => [...importedPaths(parse(path, tree.read(path) ?? '')).values()];
  const gateways = TRANSPORT_SPECS.flatMap(importsOf);
  return new Set([...gateways, ...gateways.flatMap(importsOf)]);
}

/** The `limiter.exchange(buckets, send, …)` whose `send` a call is in. */
function exchangeAround(call) {
  const isSend = ({ parent }) =>
    parent !== undefined && ts.isCallExpression(parent) && calledName(parent) === 'exchange';
  const send = ts.findAncestor(call, isSend);
  return send?.parent.arguments[1] === send ? send?.parent : undefined;
}

const saysSignal = (node) => /\bsignal\b/.test(node?.getText() ?? '');

/** Whether the caller can cancel, and only the queue or only the request hears of it, or neither. */
function dropsSignal(send, exchange) {
  const given = [exchange.arguments[4], send.arguments[2]].map(saysSignal);
  const parameters = functionAround(exchange)?.parameters ?? [];
  const isCancellable = given.some(Boolean) || parameters.some(({ name }) => saysSignal(name));
  return isCancellable && !given.every(Boolean);
}

function checkSend(send, file) {
  const exchange = exchangeAround(send);
  if (!exchange) file.hit(send, '`fetchUpstream` outside the `send` of an `exchange`');
  else if (dropsSignal(send, exchange)) {
    file.hit(exchange, 'the caller’s `signal` does not reach both the queue and the request');
  }
  if (isApi(file.path) && !file.facts.has(file.path)) {
    file.hit(send, 'a vendor call no transport spec runs');
  }
}

export default {
  rule: 'apps/api/CONTRIBUTING.md#12. Outbound transport',
  fix: 'Send it as `apps/api/src/bots-chat/modules/places/infrastructure/google-places.gateway.ts` does: `fetchUpstream` as the `send` of one `UpstreamLimiter.exchange`, the caller’s `signal` given to both. A new gateway also adds its entry to `GATEWAYS` in `apps/api/src/__tests__/upstream-transport.spec.ts`.',
  reads: (path) => isBackend(path) && isProduction(path) && !SENDS_ITSELF.test(path),
  prepare: (tree, { parse }) => provenFiles(tree, parse),
  on: {
    ImportDeclaration(node, file) {
      const from = node.moduleSpecifier.text;
      if (HTTP_CLIENT.test(from)) file.hit(node, `\`${from}\`, an HTTP client of its own`);
    },
    CallExpression(node, file) {
      const called = file.textOf(node.expression);
      if (/^(globalThis\.)?fetch$/.test(called)) file.hit(node, 'a bare `fetch`');
      if (called === 'fetchUpstream') checkSend(node, file);
    },
  },
};
