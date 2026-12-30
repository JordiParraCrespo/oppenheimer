import {
  createServer,
  type IncomingHttpHeaders,
  type Server,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { llmIsConfigured } from './llm.config';
import { LlmError, LlmRateLimitError } from './llm.errors';
import { createLlmService } from './llm.factory';
import { AnthropicLlmService } from './providers/anthropic.llm-service';
import { NoopLlmService } from './providers/noop.llm-service';
import { OpenAiCompatibleLlmService } from './providers/openai-compatible.llm-service';
import { OpenRouterLlmService } from './providers/openrouter.llm-service';
import { TogetherLlmService } from './providers/together.llm-service';

/**
 * A real server rather than a mocked `fetch`: the timeout is the behaviour that
 * matters most here, and it only means something against a socket that is
 * genuinely slow to answer.
 */
interface Seen {
  url: string;
  headers: IncomingHttpHeaders;
  body: Record<string, unknown>;
}

let server: Server;
let baseUrl: string;
let seen: Seen[];
let reply: {
  status: number;
  body: unknown;
  delayMs?: number;
  stallBodyMs?: number;
  /** Sends this much of the body, then drops the connection or pours without end. */
  after?: 'drop' | 'pour';
  headers?: Record<string, string>;
};

/** Whether the client dropped the last endless body, which is what stops it. */
let poured: { closed: boolean } | undefined;

function pour(response: ServerResponse): void {
  const mine = { closed: false };
  poured = mine;
  const chunk = Buffer.alloc(1024 * 1024, 0x20);
  const more = () => {
    while (!mine.closed && response.write(chunk));
  };
  response.on('drain', more);
  response.on('close', () => {
    mine.closed = true;
  });
  more();
}

// One server a case: a request that timed out can still arrive after its case
// ended, and must not count as the next one's.
beforeEach(async () => {
  server = createServer((request, response) => {
    // The case's own reply: a delayed one outlives the case that set it.
    const answer = reply;
    let raw = '';
    request.on('data', (chunk) => {
      raw += chunk;
    });
    request.on('end', () => {
      seen.push({
        url: request.url ?? '',
        headers: request.headers,
        body: JSON.parse(raw || '{}'),
      });
      const send = () => {
        const payload = typeof answer.body === 'string' ? answer.body : JSON.stringify(answer.body);
        response.writeHead(answer.status, {
          'content-type': 'application/json',
          ...answer.headers,
        });
        if (answer.after) {
          response.write(payload.slice(0, 5));
          if (answer.after === 'drop') setTimeout(() => response.destroy(), 5);
          else pour(response);
          return;
        }
        // Headers now, body later: the case where only reading the body is slow.
        if (answer.stallBodyMs) {
          response.flushHeaders();
          setTimeout(() => response.end(payload), answer.stallBodyMs);
        } else response.end(payload);
      };
      if (answer.delayMs) setTimeout(send, answer.delayMs);
      else send();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
});

afterEach(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => {
  seen = [];
  reply = {
    status: 200,
    body: {
      model: 'served-model',
      choices: [{ message: { role: 'assistant', content: 'Hello there' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 12, completion_tokens: 3 },
    },
  };
});

async function failure(promise: Promise<unknown>): Promise<LlmError> {
  const error = await promise.then(
    () => {
      throw new Error('expected the call to fail');
    },
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(LlmError);
  return error as LlmError;
}

describe('createLlmService', () => {
  it('builds the client each provider setting names', () => {
    expect(createLlmService({ provider: 'openrouter' })).toBeInstanceOf(OpenRouterLlmService);
    expect(createLlmService({ provider: 'together' })).toBeInstanceOf(TogetherLlmService);
    expect(createLlmService({ provider: 'anthropic' })).toBeInstanceOf(AnthropicLlmService);
    expect(createLlmService({ provider: 'openai-compatible' })).toBeInstanceOf(
      OpenAiCompatibleLlmService,
    );
    expect(createLlmService({ provider: 'none' })).toBeInstanceOf(NoopLlmService);
  });

  it('is configured only once a provider has what it needs to make a call', () => {
    expect(llmIsConfigured({ provider: 'none' })).toBe(false);
    expect(llmIsConfigured({ provider: 'openrouter' })).toBe(false);
    expect(llmIsConfigured({ provider: 'openrouter', apiKey: 'k' })).toBe(true);
    expect(llmIsConfigured({ provider: 'together', apiKey: 'k' })).toBe(true);
    expect(llmIsConfigured({ provider: 'anthropic', apiKey: 'k' })).toBe(true);
    expect(llmIsConfigured({ provider: 'openai-compatible' })).toBe(false);
    expect(llmIsConfigured({ provider: 'openai-compatible', baseUrl })).toBe(true);
  });
});

describe('OpenAiCompatibleLlmService', () => {
  it('sends the system prompt as the first message and reads the first choice', async () => {
    const llm = createLlmService({ provider: 'openai-compatible', baseUrl, model: 'a-model' });

    const completion = await llm.complete({
      system: 'Be brief.',
      messages: [{ role: 'user', content: 'Hi' }],
      maxTokens: 16,
      temperature: 0,
    });

    expect(seen[0].url).toBe('/v1/chat/completions');
    expect(seen[0].body).toEqual({
      model: 'a-model',
      messages: [
        { role: 'system', content: 'Be brief.' },
        { role: 'user', content: 'Hi' },
      ],
      max_tokens: 16,
      temperature: 0,
    });
    // No key configured means no header at all, not an empty bearer.
    expect(seen[0].headers.authorization).toBeUndefined();
    expect(completion).toEqual({
      text: 'Hello there',
      model: 'served-model',
      provider: 'openai-compatible',
      finishReason: 'stop',
      usage: { inputTokens: 12, outputTokens: 3 },
    });
  });

  it('lets a request name its own model over the default', async () => {
    const llm = createLlmService({ provider: 'openai-compatible', baseUrl, model: 'default' });
    await llm.complete({ model: 'override', messages: [{ role: 'user', content: 'Hi' }] });
    expect(seen[0].body.model).toBe('override');
  });

  it('refuses a call that names no model and has no default', async () => {
    const llm = createLlmService({ provider: 'openai-compatible', baseUrl });
    const error = await failure(llm.complete({ messages: [{ role: 'user', content: 'Hi' }] }));
    expect(error.code).toBe('not_configured');
    expect(seen).toHaveLength(0);
  });

  it('abandons a call that runs past its timeout', async () => {
    // The reply comes far later than the timeout, so "did not wait for it" is
    // the bound: one tied to the machine's speed fails on a loaded one (the
    // CI jobs run side by side).
    reply.delayMs = 3_000;
    const llm = createLlmService({ provider: 'openai-compatible', baseUrl, model: 'm' });

    const started = Date.now();
    const error = await failure(
      llm.complete({ messages: [{ role: 'user', content: 'Hi' }], timeoutMs: 50 }),
    );

    expect(error.code).toBe('timeout');
    expect(Date.now() - started).toBeLessThan(reply.delayMs / 2);
  });

  it('falls back to the configured timeout when a request sets none', async () => {
    reply.delayMs = 500;
    const llm = createLlmService({
      provider: 'openai-compatible',
      baseUrl,
      model: 'm',
      timeoutMs: 50,
    });
    const error = await failure(llm.complete({ messages: [{ role: 'user', content: 'Hi' }] }));
    expect(error.code).toBe('timeout');
  });

  it('reports the caller’s own cancellation as aborted', async () => {
    reply.delayMs = 500;
    const llm = createLlmService({ provider: 'openai-compatible', baseUrl, model: 'm' });
    const controller = new AbortController();

    const call = llm.complete({
      messages: [{ role: 'user', content: 'Hi' }],
      signal: controller.signal,
    });
    controller.abort();

    expect((await failure(call)).code).toBe('aborted');
  });

  it('carries a non-2xx status on the error', async () => {
    reply = { status: 500, body: { error: { message: 'model crashed' } } };
    const llm = createLlmService({ provider: 'openai-compatible', baseUrl, model: 'm' });

    const error = await failure(llm.complete({ messages: [{ role: 'user', content: 'Hi' }] }));

    expect(error.code).toBe('http');
    expect(error.status).toBe(500);
    expect(error.message).toContain('model crashed');
  });

  it('reports a 429 as the shared rate-limit error, with when the provider may be called again', async () => {
    reply = {
      status: 429,
      body: { error: { message: 'slow down' } },
      headers: { 'retry-after': '20' },
    };
    const llm = createLlmService({ provider: 'openai-compatible', baseUrl, model: 'm' });
    const before = Date.now();

    const error = await failure(llm.complete({ messages: [{ role: 'user', content: 'Hi' }] }));

    // The bot engines raise this same type, so a caller maps a rate limit once.
    expect(error).toBeInstanceOf(LlmRateLimitError);
    expect(error.code).toBe('rate_limited');
    expect(error.status).toBe(429);
    expect(error.message).toContain('slow down');
    expect((error as LlmRateLimitError).resetAt?.getTime()).toBeGreaterThanOrEqual(before + 20_000);
  });

  it('does not call a provider again until its Retry-After has passed', async () => {
    reply = { status: 429, body: {}, headers: { 'retry-after': '60' } };
    const llm = createLlmService({ provider: 'openai-compatible', baseUrl, model: 'm' });
    await failure(llm.complete({ messages: [{ role: 'user', content: 'Hi' }] }));
    reply = { status: 200, body: { choices: [{ message: { content: 'Hello' } }] } };

    const error = await failure(llm.complete({ messages: [{ role: 'user', content: 'Again' }] }));

    expect(error).toBeInstanceOf(LlmRateLimitError);
    expect(seen).toHaveLength(1);
  });

  it('reports a stalled error body as a timeout, not an HTTP failure', async () => {
    reply = { status: 503, body: { error: 'busy' }, stallBodyMs: 500 };
    const llm = createLlmService({ provider: 'openai-compatible', baseUrl, model: 'm' });
    const error = await failure(
      llm.complete({ messages: [{ role: 'user', content: 'Hi' }], timeoutMs: 50 }),
    );
    expect(error.code).toBe('timeout');
  });

  // What breaks this: trusting `fetch` to carry the abort, which a garbage collection can undo.
  it.each([200, 503])('ends a stalled %i though fetch has let go of its signal', async (status) => {
    const platformFetch = globalThis.fetch;
    vi.stubGlobal('fetch', (input: string, init?: RequestInit) =>
      platformFetch(input, { ...init, signal: undefined }),
    );
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    reply = { status, body: { choices: [] }, stallBodyMs: 4_000 };
    const llm = createLlmService({ provider: 'openai-compatible', baseUrl, model: 'm' });
    const stalled = llm.complete({ messages: [{ role: 'user', content: 'Hi' }], timeoutMs: 300 });
    expect((await failure(stalled)).code).toBe('timeout');

    const caller = new AbortController();
    const stopped = llm.complete({
      messages: [{ role: 'user', content: 'Hi' }],
      signal: caller.signal,
    });
    setTimeout(() => caller.abort(), 300);
    expect((await failure(stopped)).code).toBe('aborted');
  });

  // What breaks this: the wait left to `fetch` alone, or a late answer kept open with nobody to read it.
  it('ends a call whose headers are late, and drops the answer when it comes', async () => {
    const platformFetch = globalThis.fetch;
    vi.stubGlobal('fetch', (input: string, init?: RequestInit) =>
      platformFetch(input, { ...init, signal: undefined }),
    );
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });
    poured = undefined;
    reply = { status: 200, body: {}, delayMs: 600, after: 'pour' };
    const llm = createLlmService({ provider: 'openai-compatible', baseUrl, model: 'm' });
    const late = llm.complete({ messages: [{ role: 'user', content: 'Hi' }], timeoutMs: 200 });
    expect((await failure(late)).code).toBe('timeout');
    expect(poured).toBeUndefined();
    await vi.waitFor(() => expect(poured?.closed).toBe(true), 3_000);
  });

  // What breaks this: a dropped connection read as the model answering nonsense.
  it('reports a body the connection dropped as a network failure, and sends once', async () => {
    reply = { status: 200, body: { choices: [] }, after: 'drop' };
    const llm = createLlmService({ provider: 'openai-compatible', baseUrl, model: 'm' });
    const error = await failure(llm.complete({ messages: [{ role: 'user', content: 'Hi' }] }));
    expect(error.code).toBe('network');
    expect(seen).toHaveLength(1);
  });

  // What breaks this: a server someone pointed the base URL at filling the process's memory.
  it.each([
    [200, 'invalid_response'],
    [500, 'http'],
  ])('stops reading an endless %i and drops the connection', async (status, code) => {
    reply = { status, body: {}, after: 'pour' };
    const llm = createLlmService({ provider: 'openai-compatible', baseUrl, model: 'm' });
    const error = await failure(llm.complete({ messages: [{ role: 'user', content: 'Hi' }] }));
    expect(error.code).toBe(code);
    await vi.waitFor(() => expect(poured?.closed).toBe(true));
  });

  it('treats a body of the wrong shape as an invalid response', async () => {
    reply = { status: 200, body: { choices: [] } };
    const llm = createLlmService({ provider: 'openai-compatible', baseUrl, model: 'm' });
    const error = await failure(llm.complete({ messages: [{ role: 'user', content: 'Hi' }] }));
    expect(error.code).toBe('invalid_response');
  });

  it('reports an unreachable server as a network failure', async () => {
    const llm = createLlmService({
      provider: 'openai-compatible',
      baseUrl: 'http://127.0.0.1:1/v1',
      model: 'm',
    });
    const error = await failure(llm.complete({ messages: [{ role: 'user', content: 'Hi' }] }));
    expect(error.code).toBe('network');
  });
});

describe('OpenRouterLlmService', () => {
  it('authenticates with its key and introduces the app', async () => {
    const llm = createLlmService({
      provider: 'openrouter',
      apiKey: 'or-key',
      baseUrl,
      model: 'meta-llama/llama-3.1-8b-instruct',
      appName: 'Oppenheimer',
      appUrl: 'https://example.test',
    });

    const completion = await llm.complete({ messages: [{ role: 'user', content: 'Hi' }] });

    expect(seen[0].headers.authorization).toBe('Bearer or-key');
    expect(seen[0].headers['x-title']).toBe('Oppenheimer');
    expect(seen[0].headers['http-referer']).toBe('https://example.test');
    expect(completion.provider).toBe('openrouter');
  });
});

describe('a provider without what it needs', () => {
  it('refuses before reaching its host', async () => {
    // A preset has its base URL built in, so the key is what decides — and
    // `complete` asks the same predicate `isConfigured()` does.
    for (const provider of ['openrouter', 'together', 'anthropic'] as const) {
      const llm = createLlmService({ provider, baseUrl, model: 'm' });
      expect(llm.isConfigured()).toBe(false);
      const error = await failure(llm.complete({ messages: [{ role: 'user', content: 'Hi' }] }));
      expect(error.code).toBe('not_configured');
    }
    expect(seen).toHaveLength(0);
  });
});

describe('AnthropicLlmService', () => {
  it('speaks the Messages shape and joins the text blocks', async () => {
    reply.body = {
      model: 'served-model',
      content: [
        { type: 'thinking', thinking: 'hmm' },
        { type: 'text', text: 'Hello ' },
        { type: 'text', text: 'there' },
      ],
      stop_reason: 'end_turn',
      usage: { input_tokens: 9, output_tokens: 2 },
    };
    const llm = createLlmService({ provider: 'anthropic', apiKey: 'sk', baseUrl, model: 'm' });

    const completion = await llm.complete({
      system: 'Be brief.',
      messages: [{ role: 'user', content: 'Hi' }],
      maxTokens: 16,
    });

    expect(seen[0].url).toBe('/v1/messages');
    expect(seen[0].headers['x-api-key']).toBe('sk');
    expect(seen[0].headers['anthropic-version']).toBe('2023-06-01');
    expect(seen[0].body).toEqual({
      model: 'm',
      max_tokens: 16,
      system: 'Be brief.',
      messages: [{ role: 'user', content: 'Hi' }],
    });
    expect(completion).toEqual({
      text: 'Hello there',
      model: 'served-model',
      provider: 'anthropic',
      finishReason: 'end_turn',
      usage: { inputTokens: 9, outputTokens: 2 },
    });
  });
});

// What breaks this: a caller treating every completion as the model's
// answer, when `complete` hands a refusal or a cut-off back as one: only
// `finishReason`, verbatim per provider, says which it was.
describe('a completion that did not finish', () => {
  it.each([
    [
      'anthropic',
      { content: [{ type: 'text', text: 'I can’t.' }], stop_reason: 'refusal' },
      'refusal',
    ],
    [
      'openai-compatible',
      { choices: [{ message: { content: 'I can’t.' }, finish_reason: 'content_filter' }] },
      'content_filter',
    ],
    [
      'openai-compatible',
      { choices: [{ message: { content: 'I can’t.' }, finish_reason: 'length' }] },
      'length',
    ],
  ] as const)('answers %s’s %o as a completion, not an error', async (provider, body, reason) => {
    reply.body = body;
    const llm = createLlmService({ provider, apiKey: 'sk', baseUrl, model: 'm' });
    const completion = await llm.complete({ messages: [{ role: 'user', content: 'Hi' }] });
    expect(completion).toMatchObject({ text: 'I can’t.', finishReason: reason });
  });

  // What breaks this: a caller reading every refusal as a `finishReason`,
  // when the OpenAI shape's refusal with no content throws instead.
  it('rejects an OpenAI-shaped refusal that has no content as invalid_response', async () => {
    reply.body = {
      choices: [
        { message: { content: null, refusal: 'I can’t.' }, finish_reason: 'content_filter' },
      ],
    };
    const llm = createLlmService({
      provider: 'openai-compatible',
      apiKey: 'sk',
      baseUrl,
      model: 'm',
    });
    const error = await failure(llm.complete({ messages: [{ role: 'user', content: 'Hi' }] }));
    expect(error.code).toBe('invalid_response');
  });
});

describe('NoopLlmService', () => {
  it('refuses every call without touching the network', async () => {
    const error = await failure(new NoopLlmService().complete());
    expect(error.code).toBe('not_configured');
  });
});
