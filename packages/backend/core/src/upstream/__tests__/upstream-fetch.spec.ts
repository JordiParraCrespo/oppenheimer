import { createServer, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { inspect } from 'node:util';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ErrorDefinition } from '../../errors/app.error';
import { fetchUpstream } from '../upstream-fetch';
import { UpstreamLimiter } from '../upstream-limiter';

/**
 * The one way an adapter's bytes come in, against a real local server that
 * answers in chunks, stalls, overruns its cap or drops the connection: the
 * deadline is the whole call's, a body is bounded while it is read, and what
 * the headers said of the rate still counts when the body never came whole.
 */

const LIMITED: ErrorDefinition = { code: 'X_001', message: 'Slow down', httpStatus: 429 };

let server: Server;
let url: string;
let respond: (response: ServerResponse) => void;
let requests: number;

beforeEach(async () => {
  requests = 0;
  server = createServer((_request, response) => {
    requests += 1;
    respond(response);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const LIMITS = { timeoutMs: 5_000, maxBytes: 1_024 };

describe('fetchUpstream', () => {
  it('reads a chunked answer whole, a character split across chunks included, without its BOM', async () => {
    const bytes = Buffer.from('\uFEFF{"name":"Ñandú 🦤"}');
    respond = (response) => {
      response.writeHead(201, { 'x-request': 'r-1' });
      for (const byte of bytes) response.write(Buffer.from([byte]));
      response.end();
    };

    const answer = await fetchUpstream(url, { method: 'POST', body: '{}' }, LIMITS);

    expect(answer).toMatchObject({ status: 201, ok: true, tooLarge: false });
    expect(answer.headers.get('x-request')).toBe('r-1');
    expect(answer.bytes().equals(bytes)).toBe(true);
    expect(await answer.text()).toBe('{"name":"Ñandú 🦤"}');
  });

  it('reads an answer with no body as empty', async () => {
    respond = (response) => response.writeHead(204).end();

    const answer = await fetchUpstream(url, {}, LIMITS);

    expect(await answer.text()).toBe('');
  });

  // What breaks this: a deadline that stops at the headers, or that restarts with every chunk.
  it('ends a body still trickling in at the deadline', async () => {
    let gone = false;
    respond = (response) => {
      const drip = setInterval(() => response.write('.'), 10);
      response.on('close', () => {
        clearInterval(drip);
        gone = true;
      });
    };

    const started = performance.now();
    const answer = await fetchUpstream(url, {}, { ...LIMITS, timeoutMs: 1_000 });

    expect(performance.now() - started).toBeLessThan(4_000);
    expect(answer.status).toBe(200);
    await expect(answer.text()).rejects.toMatchObject({ name: 'TimeoutError' });
    await vi.waitFor(() => expect(gone).toBe(true));
  });

  it('keeps a body of exactly the cap, and refuses one byte more by its size', async () => {
    let size = LIMITS.maxBytes;
    respond = (response) => {
      response.write('x');
      response.end('x'.repeat(size - 1));
    };

    expect((await fetchUpstream(url, {}, LIMITS)).bytes()).toHaveLength(LIMITS.maxBytes);
    size += 1;
    const over = await fetchUpstream(url, {}, LIMITS);

    expect(over.tooLarge).toBe(true);
    expect(() => over.bytes()).toThrow('over 1024 bytes');
  });

  // What breaks this: an endless body read to the deadline, its socket and memory held all that time.
  it('drops the connection of an endless body once it passes the cap', async () => {
    let gone = false;
    respond = (response) => {
      const pour = setInterval(() => response.write('x'.repeat(600)), 1);
      response.on('close', () => {
        clearInterval(pour);
        gone = true;
      });
    };

    const answer = await fetchUpstream(url, {}, LIMITS);

    expect(answer.tooLarge).toBe(true);
    await vi.waitFor(() => expect(gone).toBe(true));
  });

  it('says what cut a body off, and does not ask again', async () => {
    respond = (response) => {
      response.write('{"half":');
      setTimeout(() => response.destroy(), 5);
    };

    const answer = await fetchUpstream(url, { method: 'POST' }, LIMITS);

    await expect(answer.text()).rejects.toThrow('terminated');
    expect(requests).toBe(1);
  });

  it('stops for the caller’s own cancellation, before the headers and after them', async () => {
    const early = new AbortController();
    respond = () => early.abort(new Error('turn stopped'));
    await expect(fetchUpstream(url, {}, { ...LIMITS, signal: early.signal })).rejects.toThrow(
      'turn stopped',
    );

    const late = new AbortController();
    respond = (response) => {
      response.write('{');
      setTimeout(() => late.abort(new Error('turn stopped')), 500);
    };
    const answer = await fetchUpstream(url, {}, { ...LIMITS, signal: late.signal });
    await expect(answer.text()).rejects.toThrow('turn stopped');
  });
});

/** Node's `fetch` once its weak hold on the signal is gone: it sends, and nothing aborts it. */
const deafFetch: typeof fetch = (input, init) => fetch(input, { ...init, signal: undefined });

// What breaks these: trusting `fetch` to carry the abort, which a garbage collection can undo.
describe('fetchUpstream when fetch has let go of its signal', () => {
  const DEAF = { ...LIMITS, fetch: deafFetch };

  it('ends a stalled body at the deadline, keeps no half of it and frees the connection', async () => {
    let gone = false;
    respond = (response) => {
      response.write('{"half":');
      response.on('close', () => {
        gone = true;
      });
    };

    const answer = await fetchUpstream(url, {}, { ...DEAF, timeoutMs: 500 });

    expect(() => answer.bytes()).toThrow(expect.objectContaining({ name: 'TimeoutError' }));
    await vi.waitFor(() => expect(gone).toBe(true));
  });

  it('stops a stalled body for the caller, with the caller’s own reason', async () => {
    const caller = new AbortController();
    const stopped = new Error('turn stopped');
    respond = (response) => {
      response.write('{');
      setTimeout(() => caller.abort(stopped), 200);
    };

    const answer = await fetchUpstream(url, {}, { ...DEAF, signal: caller.signal });

    expect(() => answer.bytes()).toThrow(stopped);
  });

  it('ends a call whose headers are late, and drops the answer when it comes', async () => {
    let gone = false;
    let late: ServerResponse | undefined;
    respond = (response) => {
      late = response;
      response.on('close', () => {
        gone = true;
      });
    };

    await expect(fetchUpstream(url, {}, { ...DEAF, timeoutMs: 200 })).rejects.toMatchObject({
      name: 'TimeoutError',
    });
    expect(gone).toBe(false);
    // A loop held past the deadline lets it fire before the server has taken the request.
    await vi.waitFor(() => expect(late).toBeDefined());
    late?.write('{');
    await vi.waitFor(() => expect(gone).toBe(true));
  });

  it('gives the limiter’s only slot back at the deadline', async () => {
    const limiter = new UpstreamLimiter('Example', LIMITED, undefined, {
      maxInFlight: 1,
      maxQueued: 10,
      maxWaitMs: 2_000,
    });
    respond = (response) => {
      if (requests === 1) response.write('{');
      else response.end('{}');
    };
    const call = (timeoutMs: number) =>
      limiter.exchange('app', () => fetchUpstream(url, {}, { ...DEAF, timeoutMs }));

    const [stalled, next] = await Promise.all([call(500), call(5_000)]);

    await expect(stalled.response.text()).rejects.toMatchObject({ name: 'TimeoutError' });
    expect(await next.response.text()).toBe('{}');
  });
});

describe('fetchUpstream inside the limiter', () => {
  const OPTIONS = { maxInFlight: 1, maxQueued: 10, maxWaitMs: 1_000 };

  // What breaks this: `fetch`'s own refusal let through, which quotes the key whole into the log.
  it('refuses a malformed header or address without repeating the secret in it', async () => {
    const refusals = [
      fetchUpstream(url, { headers: { authorization: 'Bearer top\nsecret' } }, LIMITS),
      fetchUpstream(url.replace('http://', 'http://user:secret@'), {}, LIMITS),
      fetchUpstream('secret', {}, LIMITS),
    ];
    for (const refusal of refusals) {
      const error = await refusal.catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(TypeError);
      expect(inspect(error)).not.toContain('secret');
    }
    expect(requests).toBe(0);
  });

  // What breaks this: a rate refusal lost because its body stalled, so the next call goes out.
  it('pauses on a refusal for rate whose body never ends', async () => {
    respond = (response) => {
      response.writeHead(429, { 'retry-after': '30' });
      response.write('{"message":');
    };
    const limiter = new UpstreamLimiter('Example', LIMITED, undefined, OPTIONS);
    const call = () =>
      limiter.exchange('app', () => fetchUpstream(url, {}, { ...LIMITS, timeoutMs: 1_000 }));

    await expect(call()).rejects.toMatchObject({ code: 'X_001', retryAfterSeconds: 30 });
    await expect(call()).rejects.toMatchObject({ code: 'X_001' });
    expect(requests).toBe(1);
  });

  it('pauses on a success that spent the last call, though its body was cut off', async () => {
    respond = (response) => {
      response.writeHead(200, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '60' });
      response.write('{');
      setTimeout(() => response.destroy(), 5);
    };
    const limiter = new UpstreamLimiter('Example', LIMITED, undefined, OPTIONS);
    const call = () => limiter.exchange('app', () => fetchUpstream(url, {}, LIMITS));

    const { response } = await call();
    await expect(response.text()).rejects.toThrow();
    await expect(call()).rejects.toMatchObject({ code: 'X_001' });
    expect(requests).toBe(1);
  });
});
