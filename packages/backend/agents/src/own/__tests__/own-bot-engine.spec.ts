/**
 * A turn on Oppenheimer's own loop through the `BotEngine` port, end to end
 * against a model on localhost speaking Anthropic Messages: our tools run
 * through `runTool` (their data handed back, the key redacted), the
 * person's messages become messages of the turn, usage and failures read
 * as today's engines report them, and only the turns meant for it reach it.
 * The loop itself is `@oppenheimer/backend-engine`'s `turn.spec.ts`.
 */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { BotEngineEvent, BotEngineTool, BotTurnRequest } from '../../bot-engine';
import { createBotEngine, runsOnOwnLoop } from '../../bot-engine.factory';
import { OwnBotEngine } from '../own-bot-engine';

const KEY = 'sk-test-key-1234567890';

const sse = (data: Record<string, unknown>) =>
  `event: ${String(data.type)}\ndata: ${JSON.stringify(data)}\n\n`;

/** An Anthropic Messages answer: text, then tool calls, ending as the calls say. */
function answer(
  text: string,
  calls: { id: string; name: string; input: unknown }[] = [],
  inputTokens = 30,
): string {
  let body = sse({
    type: 'message_start',
    message: { usage: { input_tokens: inputTokens, output_tokens: 0 } },
  });
  let index = 0;
  if (text) {
    body += sse({ type: 'content_block_start', index, content_block: { type: 'text', text: '' } });
    body += sse({ type: 'content_block_delta', index, delta: { type: 'text_delta', text } });
    body += sse({ type: 'content_block_stop', index });
    index += 1;
  }
  for (const call of calls) {
    body += sse({
      type: 'content_block_start',
      index,
      content_block: { type: 'tool_use', id: call.id, name: call.name, input: {} },
    });
    body += sse({
      type: 'content_block_delta',
      index,
      delta: { type: 'input_json_delta', partial_json: JSON.stringify(call.input) },
    });
    body += sse({ type: 'content_block_stop', index });
    index += 1;
  }
  body += sse({
    type: 'message_delta',
    delta: { stop_reason: calls.length > 0 ? 'tool_use' : 'end_turn' },
    usage: { output_tokens: 7 },
  });
  return body + sse({ type: 'message_stop' });
}

interface Reply {
  status?: number;
  headers?: Record<string, string>;
  body: string;
}

let server: Server;
let baseUrl = '';
let replies: Reply[] = [];
const sent: { messages: { role: string; content: Record<string, unknown>[] }[] }[] = [];

beforeAll(async () => {
  server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      sent.push(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      const reply = replies.shift() ?? { body: answer('out of script') };
      response.writeHead(
        reply.status ?? 200,
        reply.headers ?? { 'content-type': 'text/event-stream' },
      );
      response.end(reply.body);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((resolve) => server.close(() => resolve())));

function request(overrides: Partial<BotTurnRequest> = {}): BotTurnRequest {
  return {
    provider: 'glm',
    apiKey: KEY,
    baseUrl,
    model: 'test-model',
    systemPrompt: 'You are a bot.',
    history: [
      { role: 'user', text: 'Earlier question' },
      { role: 'assistant', text: 'Earlier answer' },
    ],
    message: 'What is the weather in Paris?',
    tools: [],
    signal: new AbortController().signal,
    engine: 'own',
    ...overrides,
  };
}

async function run(req: BotTurnRequest) {
  const events: BotEngineEvent[] = [];
  for await (const event of new OwnBotEngine().run(req)) events.push(event);
  expect(events.filter((event) => event.type === 'done')).toHaveLength(1);
  expect(events.at(-1)?.type).toBe('done');
  return events;
}

const weather: BotEngineTool = {
  name: 'get_weather',
  description: 'Weather now in one city.',
  inputSchema: { type: 'object', properties: { city: { type: 'string' } } },
  readOnly: true,
  run: async (input) => ({
    content: `18°C in ${(input as { city: string }).city}, key ${KEY}`,
    data: { source: 'test' },
  }),
};

describe('OwnBotEngine', () => {
  it('runs a turn with a tool call to its answer, as the port reports turns', async () => {
    sent.length = 0;
    replies = [
      {
        body: answer('Checking.', [
          { id: 'call_1', name: 'get_weather', input: { city: 'Paris' } },
        ]),
      },
      { body: answer('It is 18°C in Paris.') },
    ];
    const events = await run(request({ tools: [weather] }));
    expect(events.filter((event) => event.type === 'text.delta')).toEqual([
      { type: 'text.delta', text: 'Checking.' },
      { type: 'text.delta', text: 'It is 18°C in Paris.' },
    ]);
    // The model writing the call's input keeps the turn alive, as a long write must not read as silence.
    expect(events.filter((event) => event.type === 'working')).toHaveLength(1);
    expect(
      events.filter((event) => event.type !== 'text.delta' && event.type !== 'working'),
    ).toEqual([
      { type: 'text.done', text: 'Checking.' },
      { type: 'tool.started', callId: 'call_1', name: 'get_weather', input: { city: 'Paris' } },
      {
        type: 'tool.finished',
        callId: 'call_1',
        name: 'get_weather',
        output: '18°C in Paris, key [redacted]',
        isError: false,
        data: { source: 'test' },
      },
      { type: 'text.done', text: 'It is 18°C in Paris.' },
      {
        type: 'usage',
        inputTokens: 60,
        outputTokens: 14,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        context: { tokens: 30, window: null },
      },
      { type: 'done', reason: 'completed' },
    ]);
    expect(sent[0]?.messages.map((message) => message.role)).toEqual(['user', 'assistant', 'user']);
    expect(JSON.stringify(sent[1]?.messages.at(-1))).toContain('[redacted]');
    expect(JSON.stringify(sent[1])).not.toContain(KEY);
  });

  // What breaks this: a model thinking for a minute reading as a stalled turn.
  it('reports the model thinking as working, never as text', async () => {
    replies = [
      {
        body:
          sse({
            type: 'message_start',
            message: { usage: { input_tokens: 30, output_tokens: 0 } },
          }) +
          sse({ type: 'content_block_start', index: 0, content_block: { type: 'thinking' } }) +
          sse({
            type: 'content_block_delta',
            index: 0,
            delta: { type: 'thinking_delta', thinking: 'Paris is in France.' },
          }) +
          sse({ type: 'content_block_stop', index: 0 }) +
          sse({
            type: 'message_delta',
            delta: { stop_reason: 'end_turn' },
            usage: { output_tokens: 7 },
          }) +
          sse({ type: 'message_stop' }),
      },
    ];
    const events = await run(request());
    expect(events.map((event) => event.type)).toEqual(['working', 'usage', 'done']);
  });

  it('reports the context as the last call’s input against the request’s window, not the first call’s', async () => {
    replies = [
      {
        body: answer('', [{ id: 'call_1', name: 'get_weather', input: { city: 'Paris' } }], 30),
      },
      { body: answer('It is 18°C in Paris.', [], 45) },
    ];
    const events = await run(request({ tools: [weather], contextWindow: 200_000 }));
    expect(events.find((event) => event.type === 'usage')).toEqual({
      type: 'usage',
      inputTokens: 75,
      outputTokens: 14,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      context: { tokens: 45, window: 200_000 },
    });
  });

  it('ends a turn past its step limit as max_steps, with no further model call', async () => {
    sent.length = 0;
    replies = [
      { body: answer('', [{ id: 'call_1', name: 'get_weather', input: { city: 'Paris' } }]) },
    ];
    const events = await run(request({ tools: [weather], maxSteps: 1 }));
    expect(events.at(-1)).toEqual({ type: 'done', reason: 'max_steps' });
    expect(sent).toHaveLength(1);
  });

  it('makes what the person sent meanwhile a message the model reads after the results', async () => {
    sent.length = 0;
    replies = [
      { body: answer('', [{ id: 'call_1', name: 'get_weather', input: { city: 'Paris' } }]) },
      { body: answer('Rome it is.') },
    ];
    const steers = [[{ id: 'm1', text: 'Rome, not Paris.' }]];
    const events = await run(
      request({ tools: [weather], steering: { take: async () => steers.shift() ?? [] } }),
    );
    expect(events).toContainEqual({
      type: 'steered',
      callId: 'call_1',
      steers: [{ id: 'm1', text: 'Rome, not Paris.' }],
    });
    expect(sent[1]?.messages.at(-1)).toEqual({
      role: 'user',
      content: [{ type: 'text', text: 'Rome, not Paris.', cache_control: { type: 'ephemeral' } }],
    });
  });

  // What breaks this: a turn waiting out an hour-long limit inside the
  // turn, instead of failing with when it lifts for the caller to wait.
  it('reads a rate limit longer than a retry waits as the port’s, with when it lifts', async () => {
    replies = [
      {
        status: 429,
        headers: { 'content-type': 'application/json', 'retry-after': '3600' },
        body: JSON.stringify({
          type: 'error',
          error: { type: 'rate_limit_error', message: 'slow down' },
        }),
      },
    ];
    const done = (await run(request())).at(-1);
    expect(done).toMatchObject({ type: 'done', reason: 'failed', failure: 'rate_limit' });
    expect(done?.type === 'done' && done.rateLimit?.resetAt).toBeInstanceOf(Date);
  });

  it.each([
    [
      401,
      { type: 'error', error: { type: 'authentication_error', message: 'bad key' } },
      'credential',
    ],
    [
      400,
      {
        type: 'error',
        error: { type: 'invalid_request_error', message: 'Your credit balance is too low.' },
      },
      'usage_limit',
    ],
    [
      400,
      { type: 'error', error: { type: 'invalid_request_error', message: 'prompt is too long' } },
      'context',
    ],
    [
      400,
      { type: 'error', error: { type: 'invalid_request_error', message: 'unknown field' } },
      'refused',
    ],
  ] as const)(
    'reads a %i as the failure kind the chat explains (%#)',
    async (status, body, failure) => {
      replies = [
        { status, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) },
      ];
      expect((await run(request())).at(-1)).toMatchObject({
        type: 'done',
        reason: 'failed',
        failure,
      });
    },
  );

  // What breaks this: a passing overload failing the turn on the own loop,
  // where the agent SDKs retried it.
  it('sends the call again after a passing overload, and answers', async () => {
    replies = [
      {
        status: 529,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          type: 'error',
          error: { type: 'overloaded_error', message: 'busy' },
        }),
      },
      { body: answer('Back now.') },
    ];
    const events = await run(request());
    expect(events).toContainEqual({ type: 'working' });
    expect(events).toContainEqual({ type: 'text.done', text: 'Back now.' });
    expect(events.at(-1)).toEqual({ type: 'done', reason: 'completed' });
  });

  it('fails an answer cut off at the output limit, saying so, rather than calling it done', async () => {
    const cut =
      sse({ type: 'message_start', message: { usage: { input_tokens: 30, output_tokens: 0 } } }) +
      sse({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }) +
      sse({
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'text_delta', text: 'Here is the whole rep' },
      }) +
      sse({ type: 'content_block_stop', index: 0 }) +
      sse({
        type: 'message_delta',
        delta: { stop_reason: 'max_tokens' },
        usage: { output_tokens: 64 },
      }) +
      sse({ type: 'message_stop' });
    replies = [{ body: cut }];
    const done = (await run(request())).at(-1);
    expect(done).toMatchObject({ type: 'done', reason: 'failed', failure: 'other' });
    expect(done?.type === 'done' && done.error).toContain('output limit');
  });

  // What breaks this: a provider's refusal read as an answer, or as a fault
  // worth retrying, where the chat should say it was declined.
  it('fails a refusal as refused, after the words the model wrote', async () => {
    const refusal =
      sse({ type: 'message_start', message: { usage: { input_tokens: 30, output_tokens: 0 } } }) +
      sse({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }) +
      sse({
        type: 'content_block_delta',
        index: 0,
        delta: { type: 'text_delta', text: 'I can’t help with that.' },
      }) +
      sse({ type: 'content_block_stop', index: 0 }) +
      sse({
        type: 'message_delta',
        delta: { stop_reason: 'refusal' },
        usage: { output_tokens: 6 },
      }) +
      sse({ type: 'message_stop' });
    sent.length = 0;
    replies = [{ body: refusal }];
    const events = (await run(request())).filter((event) => event.type !== 'text.delta');
    expect(events).toEqual([
      { type: 'text.done', text: 'I can’t help with that.' },
      {
        type: 'usage',
        inputTokens: 30,
        outputTokens: 6,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        context: { tokens: 30, window: null },
      },
      {
        type: 'done',
        reason: 'failed',
        error: 'The provider declined to answer this request.',
        failure: 'refused',
      },
    ]);
    expect(sent).toHaveLength(1);
  });

  it('ends cancelled when Stop comes during a tool, reporting no usage and asking the model no more', async () => {
    sent.length = 0;
    replies = [
      { body: answer('', [{ id: 'call_1', name: 'get_weather', input: { city: 'Paris' } }]) },
    ];
    const controller = new AbortController();
    const stopping: BotEngineTool = {
      ...weather,
      run: async () => {
        controller.abort();
        return { content: 'ran' };
      },
    };
    const events = await run(request({ tools: [stopping], signal: controller.signal }));
    // The port cuts the stream at Stop: the call that started gets no tool.finished.
    expect(events.filter((event) => event.type !== 'working')).toEqual([
      { type: 'tool.started', callId: 'call_1', name: 'get_weather', input: { city: 'Paris' } },
      { type: 'done', reason: 'cancelled' },
    ]);
    expect(sent).toHaveLength(1);
  });

  it('refuses a Claude subscription token as a credential failure, never calling a model', async () => {
    const before = sent.length;
    const events = await run(request({ provider: 'anthropic', apiKey: 'sk-ant-oat01-abc' }));
    // No usage: nothing was spent, and a zero would read as a call that was.
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: 'done', reason: 'failed', failure: 'credential' });
    expect(sent.length).toBe(before);
  });
});

describe('createBotEngine', () => {
  it('sends a turn that asks for the own loop to it, which calls the model itself', async () => {
    sent.length = 0;
    replies = [{ body: answer('Hello from the own loop.') }];
    const events: BotEngineEvent[] = [];
    for await (const event of createBotEngine().run(request())) events.push(event);
    expect(sent).toHaveLength(1);
    expect(events).toContainEqual({ type: 'text.done', text: 'Hello from the own loop.' });
    expect(events.at(-1)).toEqual({ type: 'done', reason: 'completed' });
  });
});

describe('runsOnOwnLoop', () => {
  it.each([
    [{ engine: 'own', provider: 'glm', apiKey: KEY }, true],
    [{ engine: 'sdk', provider: 'glm', apiKey: KEY }, false],
    [{ provider: 'glm', apiKey: KEY }, false],
    [{ engine: 'own', provider: 'anthropic', apiKey: 'sk-ant-oat01-abc' }, false],
    // A ChatGPT sign-in is a subscription too: it stays on the SDK, which
    // reports the plan's windows.
    [{ engine: 'own', provider: 'chatgpt', apiKey: KEY }, false],
  ] as const)('%o → %s', (req, expected) => {
    expect(runsOnOwnLoop(req)).toBe(expected);
  });
});
