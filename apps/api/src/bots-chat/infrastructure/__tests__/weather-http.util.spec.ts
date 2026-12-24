import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { setTimeout as wait } from 'node:timers/promises';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { UpstreamLimiter } from '@oppenheimer/backend-core';
import { BotsChatWeatherRateLimitedError } from '../../application/bots-chat-errors.factory';
import { fetchWeatherBytes } from '../weather-http.util';

/**
 * A weather answer reaches its reader whole, though the limiter writes to
 * Redis before handing it over. What breaks this: leaving the body unread
 * until then with nothing holding the `Response`. Node cancels the body of one
 * it collects, which reads as empty, and an empty feed is cached as if it were
 * the provider's. Only a real `fetch` and a real collection show it.
 */
it('reads the whole body of an answer that spent the last call, however long the pause takes to store', async () => {
  setFlagsFromString('--expose-gc');
  const collect: () => void = runInNewContext('gc');
  const server = createServer((_request, response) => {
    response.setHeader('x-ratelimit-remaining', '0').end('a forecast');
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  const pauses = {
    get: async () => undefined,
    setMax: vi.fn(async (_key: string, value: number) => {
      // The second lets what the first collected be finalized.
      for (let turn = 0; turn < 2; turn += 1) {
        await wait(5);
        collect();
      }
      await wait(5);
      return value;
    }),
  };
  const limiter = new UpstreamLimiter('Weather', BotsChatWeatherRateLimitedError, pauses, {
    maxInFlight: 1,
    maxQueued: 0,
    maxWaitMs: 1_000,
  });

  const bytes = await fetchWeatherBytes(
    limiter,
    'weather',
    'Weather',
    `http://127.0.0.1:${port}/`,
    {},
    undefined,
  ).finally(() => server.close());

  expect(pauses.setMax).toHaveBeenCalledTimes(1);
  expect(Buffer.from(bytes).toString()).toBe('a forecast');
});
