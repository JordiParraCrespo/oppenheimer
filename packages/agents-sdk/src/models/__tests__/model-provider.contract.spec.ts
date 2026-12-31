/**
 * The contract every adapter keeps, run over each wire format against a
 * provider on localhost that replays recorded streams (`fixtures/`): one
 * `done`, last, and never a throw; a text answer, a tool call, parallel
 * calls and a cut-off answer read the same whatever the wire; every failure
 * is one kind of the error list; an abort keeps what arrived. The real
 * transport and SSE parser run underneath. What each adapter sends is
 * `*.request.spec.ts`.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ModelEvent, ModelRequest, WireFormat } from '../model.types.js';
import { createModelProvider, type ModelProviderId } from '../model-registry.js';
import { fixture, RecordedServer, SSE } from './recorded-server.spec-support.js';

const KEY = 'sk-test-key-1234567890';

interface Wire {
  wire: WireFormat;
  provider: ModelProviderId;
  /** A refusal for credit or quota, in the wire's words. */
  outOfCredit: { status: number; body: unknown };
  tooLong: { status: number; body: unknown };
  badRequest: { status: number; body: unknown };
  /** A key refused, echoed back in the message the way providers do. */
  auth: { status: number; body: unknown };
  /** Text, then the wire's in-stream error saying the provider is overloaded. */
  midStreamError: string;
  /** The opening of a text answer, with no end. */
  opening: string;
  /** A tool call whose arguments never finish, then how the wire ends there. */
  cutCall: { body: string; ending: 'whole' | 'cut' };
}

const sse = (name: string, data: unknown) => `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;

const WIRES: Wire[] = [
  {
    wire: 'anthropic-messages',
    provider: 'glm',
    outOfCredit: {
      status: 400,
      body: {
        type: 'error',
        error: {
          type: 'invalid_request_error',
          message: 'Your credit balance is too low to access the API.',
        },
      },
    },
    tooLong: {
      status: 400,
      body: {
        type: 'error',
        error: {
          type: 'invalid_request_error',
          message: 'prompt is too long: 210000 tokens > 200000 maximum',
        },
      },
    },
    badRequest: {
      status: 400,
      // Recorded from z.ai for a model it does not know.
      body: {
        type: 'error',
        error: {
          type: 'invalid_request_error',
          code: '1211',
          message:
            '[1211][Unknown Model, please check the model code.][2026121923141678279336504a43db]',
        },
      },
    },
    auth: {
      status: 401,
      body: {
        type: 'error',
        error: { type: 'authentication_error', message: `invalid x-api-key ${KEY}` },
      },
    },
    midStreamError:
      sse('message_start', {
        type: 'message_start',
        message: { usage: { input_tokens: 10, output_tokens: 0 } },
      }) +
      sse('content_block_start', {
        type: 'content_block_start',
        index: 0,
        content_block: { type: 'text', text: '' },
      }) +
      sse('content_block_delta', {
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'text_delta', text: 'Half an' },
      }) +
      sse('error', { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }),
    opening:
      sse('message_start', {
        type: 'message_start',
        message: { usage: { input_tokens: 10, output_tokens: 0 } },
      }) +
      sse('content_block_start', {
        type: 'content_block_start',
        index: 0,
        content_block: { type: 'text', text: '' },
      }) +
      sse('content_block_delta', {
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'text_delta', text: 'Half an' },
      }),
    cutCall: {
      body:
        sse('content_block_start', {
          type: 'content_block_start',
          index: 0,
          content_block: { type: 'tool_use', id: 'call_1', name: 'get_weather', input: {} },
        }) +
        sse('content_block_delta', {
          type: 'content_block_delta',
          index: 0,
          delta: { type: 'input_json_delta', partial_json: '{"ci' },
        }),
      ending: 'cut',
    },
  },
  {
    wire: 'openai-responses',
    provider: 'openai',
    outOfCredit: {
      status: 429,
      body: {
        error: {
          type: 'insufficient_quota',
          code: 'insufficient_quota',
          message: 'You exceeded your quota.',
        },
      },
    },
    tooLong: {
      status: 400,
      body: {
        error: {
          type: 'invalid_request_error',
          code: 'context_length_exceeded',
          message: 'Your input exceeds the context window of this model.',
        },
      },
    },
    badRequest: {
      status: 400,
      body: {
        error: {
          type: 'invalid_request_error',
          code: null,
          message: "Unsupported parameter: 'foo'.",
        },
      },
    },
    auth: {
      status: 401,
      body: {
        error: {
          type: 'invalid_request_error',
          code: 'invalid_api_key',
          message: `Incorrect API key ${KEY}`,
        },
      },
    },
    midStreamError:
      sse('response.output_text.delta', {
        type: 'response.output_text.delta',
        item_id: 'msg_1',
        delta: 'Half an',
      }) +
      sse('response.failed', {
        type: 'response.failed',
        response: {
          status: 'failed',
          error: { code: 'server_error', message: 'The server had an error.' },
        },
      }),
    opening: sse('response.output_text.delta', {
      type: 'response.output_text.delta',
      item_id: 'msg_1',
      delta: 'Half an',
    }),
    cutCall: {
      body:
        sse('response.output_item.added', {
          type: 'response.output_item.added',
          item: { id: 'fc_1', type: 'function_call', call_id: 'call_1', name: 'get_weather' },
        }) +
        sse('response.function_call_arguments.delta', {
          type: 'response.function_call_arguments.delta',
          item_id: 'fc_1',
          delta: '{"ci',
        }) +
        sse('response.incomplete', {
          type: 'response.incomplete',
          response: { incomplete_details: { reason: 'max_output_tokens' } },
        }),
      ending: 'whole',
    },
  },
  {
    wire: 'openai-chat-completions',
    provider: 'gemini',
    outOfCredit: {
      status: 429,
      body: [
        { error: { code: 'insufficient_quota', message: 'You exceeded your current quota.' } },
      ],
    },
    tooLong: {
      status: 400,
      body: [
        {
          error: {
            code: 400,
            message:
              'The input token count (1200000) exceeds the maximum number of tokens allowed (1048576).',
            status: 'INVALID_ARGUMENT',
          },
        },
      ],
    },
    badRequest: {
      status: 400,
      body: [
        {
          error: {
            code: 400,
            message: 'Invalid JSON payload received.',
            status: 'INVALID_ARGUMENT',
          },
        },
      ],
    },
    auth: {
      status: 400,
      body: [
        {
          error: {
            code: 400,
            message: `API key not valid: ${KEY}. Please pass a valid API key.`,
            status: 'INVALID_ARGUMENT',
          },
        },
      ],
    },
    midStreamError:
      `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: 'Half an' } }] })}\n\n` +
      `data: ${JSON.stringify({ error: { code: 'server_error', message: 'The model is overloaded.' } })}\n\n`,
    opening: `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: 'Half an' } }] })}\n\n`,
    cutCall: {
      body:
        `data: ${JSON.stringify({
          choices: [
            {
              index: 0,
              delta: {
                tool_calls: [
                  { index: 0, id: 'call_1', function: { name: 'get_weather', arguments: '{"ci' } },
                ],
              },
            },
          ],
        })}\n\n` +
        `data: ${JSON.stringify({ choices: [{ index: 0, finish_reason: 'length', delta: {} }] })}\n\n` +
        'data: [DONE]\n\n',
      ending: 'whole',
    },
  },
];

const REQUEST: ModelRequest = {
  model: 'test-model',
  system: 'Answer in one short sentence.',
  messages: [{ role: 'user', content: [{ type: 'text', text: 'What is the capital of France?' }] }],
  tools: [
    {
      name: 'get_weather',
      description: 'Weather now in one city.',
      inputSchema: { type: 'object', properties: { city: { type: 'string' } }, required: ['city'] },
    },
  ],
};

/** Every event, checking the one-`done`-last contract on the way. */
async function collect(stream: AsyncIterable<ModelEvent>) {
  const events: ModelEvent[] = [];
  for await (const event of stream) events.push(event);
  const done = events.filter((event) => event.type === 'done');
  expect(done).toHaveLength(1);
  expect(events.at(-1)?.type).toBe('done');
  return { events, done: done[0] as Extract<ModelEvent, { type: 'done' }> };
}

const json = (body: unknown) => JSON.stringify(body);
const JSON_HEADERS = { 'content-type': 'application/json' };

describe.each(WIRES)('$wire', (wire) => {
  const server = new RecordedServer();
  let baseUrl = '';
  const provider = () => createModelProvider({ provider: wire.provider, apiKey: KEY, baseUrl });
  const run = (signal = new AbortController().signal) =>
    collect(provider().stream(REQUEST, signal));

  beforeAll(async () => {
    baseUrl = await server.start();
  });
  afterAll(() => server.stop());

  it('reads a text answer as text and ends the turn', async () => {
    server.answer({ body: fixture(wire.wire, 'text') });
    const { events, done } = await run();
    const text = events
      .flatMap((event) => (event.type === 'text.delta' ? [event.text] : []))
      .join('');
    expect(text).toContain('Paris');
    expect(done.reason).toBe('end_turn');
    expect(done.message.content.filter((part) => part.type === 'text')).toEqual([
      { type: 'text', text },
    ]);
    expect(done.usage.inputTokens).toBeGreaterThan(0);
    expect(done.usage.outputTokens).toBeGreaterThan(0);
  });

  it('reads a tool call with its parsed arguments and waits for its result', async () => {
    server.answer({ body: fixture(wire.wire, 'tool') });
    const { events, done } = await run();
    const start = events.findIndex((event) => event.type === 'tool_call.start');
    const end = events.findIndex((event) => event.type === 'tool_call.end');
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const calls = done.message.content.filter((part) => part.type === 'tool_call');
    expect(calls).toEqual([
      expect.objectContaining({ name: 'get_weather', input: { city: 'Paris' } }),
    ]);
    expect(done.reason).toBe('tool_use');
  });

  it('reads parallel tool calls as separate calls in the order they were made', async () => {
    server.answer({ body: fixture(wire.wire, 'parallel') });
    const { done } = await run();
    const calls = done.message.content.flatMap((part) => (part.type === 'tool_call' ? [part] : []));
    expect(calls.map((call) => call.input)).toEqual([{ city: 'Paris' }, { city: 'Rome' }]);
    expect(new Set(calls.map((call) => call.id)).size).toBe(2);
    expect(done.reason).toBe('tool_use');
  });

  it('says an answer that hit the output limit was cut off, keeping its text', async () => {
    server.answer({ body: fixture(wire.wire, 'max-tokens') });
    const { done } = await run();
    expect(done.reason).toBe('max_tokens');
    expect(done.message.content.some((part) => part.type === 'text' && part.text !== '')).toBe(
      true,
    );
  });

  it('reads a 429 as a rate limit lifting when Retry-After says', async () => {
    server.answer({
      status: 429,
      headers: { ...JSON_HEADERS, 'retry-after': '7' },
      body: json({ error: { type: 'rate_limit_error', message: 'Slow down.' } }),
    });
    const before = Date.now();
    const { done } = await run();
    expect(done.reason).toBe('error');
    expect(done.error).toMatchObject({
      kind: 'rate_limited',
      retryable: true,
      outOfCredit: false,
      status: 429,
    });
    const resetAt = done.error?.resetAt?.getTime() ?? 0;
    expect(resetAt).toBeGreaterThanOrEqual(before + 7000);
    expect(resetAt).toBeLessThanOrEqual(Date.now() + 7000);
  });

  it('reads an account out of credit as a rate limit no retry on this key cures', async () => {
    server.answer({
      status: wire.outOfCredit.status,
      headers: JSON_HEADERS,
      body: json(wire.outOfCredit.body),
    });
    const { done } = await run();
    expect(done.error).toMatchObject({ kind: 'rate_limited', outOfCredit: true, retryable: false });
  });

  it.each([529, 503, 500])(
    'reads a %i as the provider overloaded, worth a retry',
    async (status) => {
      server.answer({ status, headers: JSON_HEADERS, body: json({ error: { message: 'busy' } }) });
      const { done } = await run();
      expect(done.error).toMatchObject({ kind: 'overloaded', retryable: true });
    },
  );

  it('reads a refused key as auth, with the key kept out of the message', async () => {
    server.answer({ status: wire.auth.status, headers: JSON_HEADERS, body: json(wire.auth.body) });
    const { done } = await run();
    expect(done.error).toMatchObject({ kind: 'auth', retryable: false });
    expect(done.error?.message).not.toContain(KEY);
    expect(done.error?.message).toContain('[redacted]');
  });

  it("reads a request past the model's window as context_too_long", async () => {
    server.answer({
      status: wire.tooLong.status,
      headers: JSON_HEADERS,
      body: json(wire.tooLong.body),
    });
    const { done } = await run();
    expect(done.error).toMatchObject({ kind: 'context_too_long', retryable: false });
  });

  it('reads any other refusal of the request as bad_request', async () => {
    server.answer({
      status: wire.badRequest.status,
      headers: JSON_HEADERS,
      body: json(wire.badRequest.body),
    });
    const { done } = await run();
    expect(done.error).toMatchObject({ kind: 'bad_request', retryable: false });
  });

  it("reads the wire's in-stream error as one of the list, keeping the text before it", async () => {
    server.answer({ body: wire.midStreamError });
    const { done } = await run();
    expect(done.reason).toBe('error');
    expect(done.error).toMatchObject({ kind: 'overloaded' });
    expect(done.message.content).toEqual([{ type: 'text', text: 'Half an' }]);
  });

  it('ends as aborted on Stop mid-stream, keeping the text that arrived', async () => {
    server.answer({ body: wire.opening, ending: 'hang' });
    const controller = new AbortController();
    const events: ModelEvent[] = [];
    for await (const event of provider().stream(REQUEST, controller.signal)) {
      events.push(event);
      if (event.type === 'text.delta' && event.text.includes('an')) controller.abort();
    }
    const done = events.at(-1);
    expect(events.filter((event) => event.type === 'done')).toHaveLength(1);
    expect(done).toMatchObject({ type: 'done', reason: 'aborted' });
    expect(done?.type === 'done' && done.message.content).toEqual([
      { type: 'text', text: 'Half an' },
    ]);
    expect(done?.type === 'done' && done.error).toBeFalsy();
  });

  it('ends as aborted without sending when the signal fired before the call', async () => {
    const before = server.received.length;
    const controller = new AbortController();
    controller.abort();
    const { done } = await run(controller.signal);
    expect(done.reason).toBe('aborted');
    expect(server.received.length).toBe(before);
  });

  it('reads a stream cut off before the model finished as a network error, keeping what arrived', async () => {
    server.answer({ body: wire.opening, ending: 'cut' });
    const { done } = await run();
    expect(done.error).toMatchObject({ kind: 'network', retryable: true });
    expect(done.message.content).toEqual([{ type: 'text', text: 'Half an' }]);
  });

  it('leaves a tool call whose arguments never finished out of the message', async () => {
    server.answer({ body: wire.cutCall.body, ending: wire.cutCall.ending });
    const { done } = await run();
    expect(done.message.content.filter((part) => part.type === 'tool_call')).toEqual([]);
    expect(done.reason).not.toBe('tool_use');
  });

  it('stops the provider when the caller stops reading', async () => {
    server.answer({ body: wire.opening, ending: 'hang' });
    const before = server.closedEarly;
    for await (const event of provider().stream(REQUEST, new AbortController().signal)) {
      if (event.type === 'text.delta') break;
    }
    await expect.poll(() => server.closedEarly, { timeout: 2000 }).toBe(before + 1);
  });

  it('reads a stream that ended cleanly but early as a network error', async () => {
    server.answer({ body: wire.opening });
    const { done } = await run();
    expect(done.error).toMatchObject({ kind: 'network' });
  });

  it('reads a 200 that is not a stream as an error, not as an empty answer', async () => {
    server.answer({ status: 200, headers: JSON_HEADERS, body: json(wire.badRequest.body) });
    const { done } = await run();
    expect(done.reason).toBe('error');
    expect(done.error?.kind).toBe('bad_request');
  });

  it('reads an unreachable provider as a network error', async () => {
    const closed = createModelProvider({
      provider: wire.provider,
      apiKey: KEY,
      baseUrl: 'http://127.0.0.1:1',
    });
    const { done } = await collect(closed.stream(REQUEST, new AbortController().signal));
    expect(done.error).toMatchObject({ kind: 'network', retryable: true });
  });
});

/**
 * The error bodies each provider really sends, where a status or a code
 * alone would mislead: a per-minute limit whose message mentions quota and
 * billing, a refused key answered 400, an error with no message.
 */
describe('provider error bodies', () => {
  const server = new RecordedServer();
  let baseUrl = '';
  beforeAll(async () => {
    baseUrl = await server.start();
  });
  afterAll(() => server.stop());

  async function errorFor(provider: ModelProviderId, status: number, body: unknown) {
    server.answer({ status, headers: JSON_HEADERS, body: json(body) });
    const { done } = await collect(
      createModelProvider({ provider, apiKey: KEY, baseUrl }).stream(
        REQUEST,
        new AbortController().signal,
      ),
    );
    return done.error;
  }

  it("reads Gemini's per-minute limit as a rate limit worth waiting for, though it mentions quota and billing", async () => {
    const error = await errorFor('gemini', 429, [
      {
        error: {
          code: 429,
          message:
            'You exceeded your current quota, please check your plan and billing details. Please retry in 21s.',
          status: 'RESOURCE_EXHAUSTED',
        },
      },
    ]);
    expect(error).toMatchObject({ kind: 'rate_limited', outOfCredit: false, retryable: true });
  });

  it("reads Gemini's depleted prepaid balance, also RESOURCE_EXHAUSTED, as out of credit", async () => {
    const error = await errorFor('gemini', 429, [
      {
        error: {
          code: 429,
          message:
            'Your prepayment credits are depleted. Please go to AI Studio at https://ai.studio/projects to manage your project and billing.',
          status: 'RESOURCE_EXHAUSTED',
        },
      },
    ]);
    expect(error).toMatchObject({ kind: 'rate_limited', outOfCredit: true, retryable: false });
  });

  it("reads Gemini's expired key, answered 400, as auth", async () => {
    const error = await errorFor('gemini', 400, [
      {
        error: {
          code: 400,
          message: 'API key expired. Please renew the API key.',
          status: 'INVALID_ARGUMENT',
        },
      },
    ]);
    expect(error).toMatchObject({ kind: 'auth' });
  });

  it("reads OpenAI's rate limit that links to billing as a rate limit worth waiting for", async () => {
    const error = await errorFor('openai', 429, {
      error: {
        type: 'requests',
        code: 'rate_limit_exceeded',
        message:
          'Rate limit reached for requests per min. Add a payment method at https://platform.openai.com/account/billing to increase it.',
      },
    });
    expect(error).toMatchObject({ kind: 'rate_limited', outOfCredit: false, retryable: true });
  });

  it("reads xAI's refused key, answered 400 with the error as a string, as auth", async () => {
    const error = await errorFor('xai', 400, {
      code: 'Client specified an invalid argument',
      error: `Incorrect API key provided: ${KEY}. You can obtain an API key from https://console.x.ai.`,
    });
    expect(error).toMatchObject({ kind: 'auth' });
    expect(error?.message).not.toContain(KEY);
  });

  it('reads a 401 as auth even when the body calls it an invalid request', async () => {
    const error = await errorFor('openai', 401, {
      error: {
        type: 'invalid_request_error',
        code: null,
        message: "You didn't provide an API key.",
      },
    });
    expect(error).toMatchObject({ kind: 'auth' });
  });

  it('reads a 400 that only says a value exceeds the maximum as bad_request, not context_too_long', async () => {
    const error = await errorFor('openai', 400, {
      error: {
        type: 'invalid_request_error',
        code: null,
        message:
          "Invalid 'metadata': string too long. The value exceeds the maximum allowed length of 512.",
      },
    });
    expect(error).toMatchObject({ kind: 'bad_request' });
  });

  it("reads Anthropic's input-plus-max_tokens refusal as context_too_long", async () => {
    const error = await errorFor('anthropic', 400, {
      type: 'error',
      error: {
        type: 'invalid_request_error',
        message: 'input length and `max_tokens` exceed context limit: 190000 + 64000 > 200000',
      },
    });
    expect(error).toMatchObject({ kind: 'context_too_long' });
  });

  // What breaks this: a code the list does not know reads as `overloaded`: a refused
  // request is sent again, a spent quota never hands over to the next key, and one
  // asked to slow down ends as the provider being down. A code beats the words, so a
  // limit on tokens a minute is not a full context; a wide code leaves it to them.
  it.each<[code: string, message: string, named: object]>([
    ...[
      'cyber_policy',
      'bio_policy',
      'misalignment_policy_violation',
      'image_content_policy_violation',
      'invalid_prompt',
      'invalid_image',
      'invalid_image_format',
      'invalid_base64_image',
      'invalid_image_mode',
      'invalid_image_url',
      'image_too_large',
      'image_too_small',
      'image_parse_error',
      'image_file_too_large',
      'image_file_not_found',
      'unsupported_image_media_type',
      'empty_image_file',
    ].map((code): [string, string, object] => [
      code,
      'Refused.',
      { kind: 'bad_request', retryable: false },
    ]),
    ['invalid_prompt', 'It asks about a context window.', { kind: 'bad_request' }],
    ['failed_to_download_image', 'Refused.', { kind: 'overloaded', retryable: true }],
    ['slow_down', 'Slow down.', { kind: 'rate_limited', outOfCredit: false, retryable: true }],
    ['rate_limit_exceeded', 'Too many tokens per min.', { kind: 'rate_limited', retryable: true }],
    ['insufficient_quota', 'Spent.', { kind: 'rate_limited', outOfCredit: true, retryable: false }],
    ['authentication_error', 'Refused.', { kind: 'auth', retryable: false }],
    ['invalid_request_error', 'Unknown field.', { kind: 'bad_request', retryable: false }],
    ['invalid_request_error', "Over the model's maximum context.", { kind: 'context_too_long' }],
    ['invalid_request_error', 'Incorrect API key provided.', { kind: 'auth' }],
  ])('reads a stream OpenAI failed with %s, "%s", as its kind', async (code, message, named) => {
    const failed = {
      type: 'response.failed',
      response: { status: 'failed', error: { code, message } },
    };
    server.answer({ body: `event: response.failed\ndata: ${json(failed)}\n\n` });
    const { done } = await collect(
      createModelProvider({ provider: 'openai', apiKey: KEY, baseUrl }).stream(
        REQUEST,
        new AbortController().signal,
      ),
    );
    expect(done.error).toMatchObject(named);
  });

  it.each([
    ['INVALID_ARGUMENT', { kind: 'bad_request', retryable: false }],
    ['UNAUTHENTICATED', { kind: 'auth', retryable: false }],
    ['PERMISSION_DENIED', { kind: 'auth', retryable: false }],
    ['RESOURCE_EXHAUSTED', { kind: 'rate_limited', retryable: true }],
  ])("reads Gemini's %s in the stream as its kind", async (status, named) => {
    const error = { code: 400, status, message: 'Refused.' };
    server.answer({ body: `data: ${json({ error })}\n\n` });
    const { done } = await collect(
      createModelProvider({ provider: 'gemini', apiKey: KEY, baseUrl }).stream(
        REQUEST,
        new AbortController().signal,
      ),
    );
    expect(done.error).toMatchObject(named);
  });

  // The code says more than the type, and an unknown code leaves it to the type.
  it.each([
    [{ code: 'insufficient_quota', type: 'rate_limit_error' }, true],
    [{ code: 'a_new_code', type: 'rate_limit_error' }, false],
  ])('reads the error %o by its code, then its type', async (named, outOfCredit) => {
    const response = { status: 'failed', error: { ...named, message: 'Refused.' } };
    const failed = json({ type: 'response.failed', response });
    server.answer({ body: `event: response.failed\ndata: ${failed}\n\n` });
    const { done } = await collect(
      createModelProvider({ provider: 'openai', apiKey: KEY, baseUrl }).stream(
        REQUEST,
        new AbortController().signal,
      ),
    );
    expect(done.error).toMatchObject({ kind: 'rate_limited', outOfCredit });
  });

  it('reads an in-stream error with a numeric code and no message as one of the list, not a crash', async () => {
    server.answer({ body: `data: ${json({ error: { code: 500, status: 'INTERNAL' } })}\n\n` });
    const { done } = await collect(
      createModelProvider({ provider: 'gemini', apiKey: KEY, baseUrl }).stream(
        REQUEST,
        new AbortController().signal,
      ),
    );
    expect(done.error).toMatchObject({ kind: 'overloaded' });
    expect(done.error?.message).toContain('500');
  });
});

describe('the recorded event stream', () => {
  const server = new RecordedServer();
  let baseUrl = '';
  beforeAll(async () => {
    baseUrl = await server.start();
  });
  afterAll(() => server.stop());

  it('streams the model reasoning as thinking before the call, apart from the answer', async () => {
    server.answer({ body: fixture('openai-chat-completions', 'tool') });
    const provider = createModelProvider({ provider: 'gemini', apiKey: KEY, baseUrl });
    const { events, done } = await collect(provider.stream(REQUEST, new AbortController().signal));
    const thinking = events.findIndex((event) => event.type === 'thinking.delta');
    expect(thinking).toBeGreaterThan(-1);
    expect(thinking).toBeLessThan(events.findIndex((event) => event.type === 'tool_call.start'));
    expect(done.message.content[0]).toMatchObject({ type: 'thinking' });
  });

  it('keeps encrypted reasoning on the message so the next request can send it back', async () => {
    server.answer({ body: fixture('openai-responses', 'tool') });
    const provider = createModelProvider({ provider: 'openai', apiKey: KEY, baseUrl });
    const { done } = await collect(provider.stream(REQUEST, new AbortController().signal));
    expect(done.message.content[0]).toMatchObject({
      type: 'thinking',
      text: 'The user asks for weather in Paris.',
      replay: { wire: 'openai-responses' },
    });
    expect(done.usage).toMatchObject({
      inputTokens: 120,
      cacheReadTokens: 64,
      cacheWriteTokens: 32,
    });
  });

  it("reads Gemini's parallel calls sent without an index as separate calls, each with its signature", async () => {
    server.answer({ body: fixture('openai-chat-completions', 'parallel-no-index') });
    const provider = createModelProvider({ provider: 'gemini', apiKey: KEY, baseUrl });
    const { done } = await collect(provider.stream(REQUEST, new AbortController().signal));
    const calls = done.message.content.flatMap((part) => (part.type === 'tool_call' ? [part] : []));
    expect(calls.map((call) => [call.id, call.input])).toEqual([
      ['call_paris', { city: 'Paris' }],
      ['call_rome', { city: 'Rome' }],
    ]);
    expect(calls[0]?.replay).toEqual({
      wire: 'openai-chat-completions',
      data: JSON.stringify({ google: { thought_signature: 'sig-paris' } }),
    });
    expect(done.reason).toBe('tool_use');
  });

  it('marks a failure after a complete tool call as not worth sending again, which would run the tool twice', async () => {
    const body =
      sse('content_block_start', {
        type: 'content_block_start',
        index: 0,
        content_block: { type: 'tool_use', id: 'call_1', name: 'get_weather', input: {} },
      }) +
      sse('content_block_delta', {
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'input_json_delta', partial_json: '{"city":"Paris"}' },
      }) +
      sse('content_block_stop', { type: 'content_block_stop', index: 0 });
    server.answer({ body, ending: 'cut' });
    const provider = createModelProvider({ provider: 'glm', apiKey: KEY, baseUrl });
    const { done } = await collect(provider.stream(REQUEST, new AbortController().signal));
    expect(done.message.content).toEqual([
      expect.objectContaining({ type: 'tool_call', id: 'call_1' }),
    ]);
    expect(done.error).toMatchObject({ kind: 'network', afterToolCall: true, retryable: false });
  });

  it('answers arguments that are not a JSON object with a call that says so instead of guessing', async () => {
    const body =
      sse('content_block_start', {
        type: 'content_block_start',
        index: 0,
        content_block: { type: 'tool_use', id: 'call_1', name: 'get_weather', input: {} },
      }) +
      sse('content_block_delta', {
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'input_json_delta', partial_json: '{"city": Paris' },
      }) +
      sse('content_block_stop', { type: 'content_block_stop', index: 0 }) +
      sse('message_delta', {
        type: 'message_delta',
        delta: { stop_reason: 'tool_use' },
        usage: { output_tokens: 5 },
      }) +
      sse('message_stop', { type: 'message_stop' });
    server.answer({ body, headers: SSE });
    const provider = createModelProvider({ provider: 'glm', apiKey: KEY, baseUrl });
    const { done } = await collect(provider.stream(REQUEST, new AbortController().signal));
    expect(done.message.content).toEqual([
      expect.objectContaining({
        type: 'tool_call',
        id: 'call_1',
        input: {},
        inputError: expect.any(String),
      }),
    ]);
    expect(done.reason).toBe('tool_use');
  });
});
