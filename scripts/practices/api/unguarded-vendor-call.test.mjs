import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hitsIn, linesIn } from '../support/harness.mjs';
import practice from './unguarded-vendor-call.mjs';

const WEATHER = 'apps/api/src/weather/infrastructure';
const GATEWAY = `${WEATHER}/sunny.gateway.ts`;
const RUN_BY_SPEC = {
  'apps/api/src/__tests__/upstream-transport.spec.ts':
    "import { SunnyGateway } from '../weather/infrastructure/sunny.gateway';",
};

/** The lines hit in a gateway that a transport spec runs, with one method of this signature and body. */
function sending(signature, body) {
  const text = `export class SunnyGateway {\n${signature} {\n${body}\n}\n}`;
  const hits = hitsIn(practice, { ...RUN_BY_SPEC, [GATEWAY]: text });
  return hits.map((hit) => Number(hit.split(':').at(-1)));
}

test('a request sent with a client of its own is a hit', () => {
  assert.deepEqual(linesIn(practice, GATEWAY, 'await fetch(url);'), [1]);
  assert.deepEqual(linesIn(practice, GATEWAY, 'await globalThis.fetch(url);'), [1]);
  for (const client of ['axios', 'got', 'ky', 'node-fetch', 'undici', '@nestjs/axios']) {
    assert.deepEqual(linesIn(practice, GATEWAY, `import send from '${client}';`), [1], client);
  }
});

test('a port that fetches is no vendor call, and the model package has a transport of its own', () => {
  assert.deepEqual(linesIn(practice, GATEWAY, 'await this.pages.fetch(url);'), []);
  assert.deepEqual(linesIn(practice, 'packages/backend/llm/src/a.client.ts', 'fetch(url);'), []);
});

test('a request goes out only as the `send` of an exchange', () => {
  const alone = 'return fetchUpstream(url, {}, { timeoutMs });';
  const within = 'return this.limiter.exchange(KEY, () => fetchUpstream(url, {}, { timeoutMs }));';
  const readingIt =
    'return this.limiter.exchange(KEY, send, () => fetchUpstream(url, {}, { timeoutMs }));';
  assert.deepEqual(sending('find()', alone), [3]);
  assert.deepEqual(sending('find()', within), []);
  assert.deepEqual(sending('find()', readingIt), [3]);
});

test('a signal that reaches the queue or the request alone, or neither, is a hit', () => {
  const exchange = (request, queue) =>
    `return this.limiter.exchange(KEY, () => fetchUpstream(url, {}, ${request}), refusal, 1${queue});`;
  const cancellable = 'find(signal?: AbortSignal)';
  assert.deepEqual(sending(cancellable, exchange('{ signal }', '')), [3]);
  assert.deepEqual(sending(cancellable, exchange('{}', ', signal')), [3]);
  assert.deepEqual(sending(cancellable, exchange('{}', '')), [3]);
  assert.deepEqual(sending(cancellable, exchange('{ signal }', ', signal')), []);
  assert.deepEqual(sending("find(init: Omit<RequestInit, 'signal'>)", exchange('{}', '')), []);
});

test('a file that sends is run by a transport spec, itself or through the gateway that calls it', () => {
  const request = `${WEATHER}/sunny-request.util.ts`;
  const sends = 'limiter.exchange(KEY, () => fetchUpstream(url, {}, {}));';
  const gateway = "import { sunnyRequest } from './sunny-request.util';";
  assert.deepEqual(hitsIn(practice, { [request]: sends }), [`${request}:1`]);
  const proven = { ...RUN_BY_SPEC, [GATEWAY]: gateway, [request]: sends };
  assert.deepEqual(hitsIn(practice, proven), []);
});
