/**
 * The OpenAI engine through the real Agents SDK, against a local server
 * that speaks the Responses API's stream: the key and base URL reach the
 * request, history goes in as input items, a tool call runs our tool and
 * its output goes back to the model, and the stream comes out as the
 * engine's events. What the scripted spec cannot see: that the SDK is
 * wired as the adapter assumes. The server answers as ChatGPT's backend
 * does, with the subscription's usage windows in its headers, which only a
 * ChatGPT turn reads.
 */
import { describe, expect, it } from 'vitest';
import type { BotEngineEvent } from '../../bot-engine';
import { steerNote } from '../../turn';
import { ChatgptBotEngine } from '../chatgpt-bot-engine';
import { OpenAiBotEngine } from '../openai-bot-engine';
import { TURN_MS, useLocalModelServer } from './local-model-server.spec-support';

const KEY = 'sk-local-0123456789';

const usage = {
  input_tokens: 11,
  output_tokens: 3,
  total_tokens: 14,
  input_tokens_details: { cached_tokens: 0 },
  output_tokens_details: { reasoning_tokens: 0 },
};

/** The SSE body of one streamed response whose output is `item`. */
function streamOf(
  id: string,
  item: Record<string, unknown>,
  deltas: string[] = [],
  reported: Record<string, unknown> = usage,
): string {
  const response = {
    id,
    object: 'response',
    status: 'completed',
    model: 'model-placeholder',
    output: [item],
    usage: reported,
  };
  const events = [
    { type: 'response.created', response: { ...response, status: 'in_progress', output: [] } },
    {
      type: 'response.output_item.added',
      output_index: 0,
      item: { ...item, status: 'in_progress' },
    },
    ...deltas.map((delta) => ({
      type: 'response.output_text.delta',
      item_id: item.id,
      output_index: 0,
      content_index: 0,
      delta,
    })),
    { type: 'response.output_item.done', output_index: 0, item },
    { type: 'response.completed', response },
  ];
  return sse(events);
}

/** Events as the SSE body the Responses API streams them in. */
function sse(events: Array<{ type: string }>): string {
  return events
    .map(
      (event, sequence) =>
        `event: ${event.type}\ndata: ${JSON.stringify({ ...event, sequence_number: sequence })}\n\n`,
    )
    .join('');
}

/** OpenAI's words for a failure on its side, whatever the request was (a placeholder of their shape). */
const PROCESSING_ERROR =
  'An error occurred while processing your request. You can retry your request.';

const failedResponse = {
  id: 'resp_f',
  object: 'response',
  status: 'failed',
  model: 'model-placeholder',
  output: [],
};

const started = {
  type: 'response.created',
  response: { ...failedResponse, status: 'in_progress' },
};

const callTool = streamOf('resp_1', {
  type: 'function_call',
  id: 'fc_1',
  call_id: 'call_1',
  name: 'get_time',
  arguments: '{"zone":"UTC"}',
  status: 'completed',
});

const answer = streamOf(
  'resp_2',
  {
    type: 'message',
    id: 'msg_1',
    role: 'assistant',
    status: 'completed',
    content: [{ type: 'output_text', text: 'It is 13:37.', annotations: [] }],
  },
  ['It is ', '13:37.'],
);

// The windows move with each answer: the turn reports the last one's.
const local = useLocalModelServer(
  '/v1',
  () => [callTool, answer],
  (count) => ({
    'x-codex-primary-used-percent': String(10 * count + 0.5),
    'x-codex-primary-window-minutes': '300',
    'x-codex-primary-reset-at': '1793040000',
    'x-codex-secondary-used-percent': String(10 * count),
    'x-codex-secondary-window-minutes': '10080',
  }),
);

describe('OpenAiBotEngine on the Agents SDK', () => {
  // What breaks this: the compactor not wired as the SDK's input filter, so
  // an OpenAI, ChatGPT or Grok turn past its threshold sends everything it
  // read on every call and runs out of window, now that a turn has no step limit.
  it(
    'folds what the turn read into a summary before a call that would pass its threshold',
    async () => {
      const summary = streamOf('resp_s', {
        type: 'message',
        id: 'msg_s',
        role: 'assistant',
        status: 'completed',
        content: [{ type: 'output_text', text: '## Goal\nTell the time.', annotations: [] }],
      });
      local.replies = [summary, callTool, answer];
      const earlier = 'An earlier answer about clocks. '.repeat(120);
      const events: BotEngineEvent[] = [];
      for await (const event of new OpenAiBotEngine().run({
        provider: 'openai',
        apiKey: KEY,
        baseUrl: local.baseUrl,
        model: 'model-placeholder',
        contextWindow: 1_000,
        systemPrompt: 'You are a bot.',
        history: [
          { role: 'user', text: 'Tell me about clocks.' },
          { role: 'assistant', text: earlier },
        ],
        message: 'What time is it?',
        tools: [
          {
            name: 'get_time',
            description: 'The time',
            inputSchema: { type: 'object', properties: { zone: { type: 'string' } } },
            run: async () => ({ content: '13:37 UTC' }),
          },
        ],
        signal: AbortSignal.timeout(20_000),
        scratchDir: '/unused',
      })) {
        events.push(event);
      }

      expect(local.requests).toHaveLength(3);
      const [summarize, firstCall, secondCall] = local.requests;
      expect(JSON.stringify(summarize.body.input)).toContain('An earlier answer about clocks.');
      expect(summarize.body.tools ?? []).toEqual([]);
      for (const call of [firstCall, secondCall]) {
        const sent = JSON.stringify(call.body.input);
        expect(sent).toContain('## Goal');
        expect(sent).toContain('What time is it?');
        expect(sent).not.toContain('An earlier answer about clocks.');
      }
      expect(events).toContainEqual(expect.objectContaining({ type: 'compacted' }));
      expect(events.at(-1)).toEqual({ type: 'done', reason: 'completed' });
    },
    TURN_MS,
  );

  it(
    'runs a turn with a tool call over the Responses API',
    async () => {
      const events: BotEngineEvent[] = [];
      for await (const event of new OpenAiBotEngine().run({
        provider: 'openai',
        apiKey: KEY,
        baseUrl: local.baseUrl,
        model: 'model-placeholder',
        effort: 'low',
        cacheKey: 'conversation-placeholder',
        systemPrompt: 'You are a bot.',
        history: [
          { role: 'user', text: 'Hi' },
          { role: 'assistant', text: 'Hello.' },
        ],
        message: 'What time is it?',
        tools: [
          {
            name: 'get_time',
            description: 'The time',
            inputSchema: { type: 'object', properties: { zone: { type: 'string' } } },
            run: async () => {
              throw new Error('clock broken');
            },
          },
        ],
        signal: AbortSignal.timeout(20_000),
        scratchDir: '/unused',
      })) {
        events.push(event);
      }

      expect(events).toEqual([
        { type: 'tool.started', callId: 'call_1', name: 'get_time', input: { zone: 'UTC' } },
        {
          type: 'tool.finished',
          callId: 'call_1',
          name: 'get_time',
          output: 'clock broken',
          isError: true,
        },
        { type: 'text.delta', text: 'It is ' },
        { type: 'text.delta', text: '13:37.' },
        { type: 'text.done', text: 'It is 13:37.' },
        // What the last call was sent; a key's turn reads no plan windows.
        {
          type: 'usage',
          inputTokens: 22,
          outputTokens: 6,
          cacheReadTokens: 0,
          context: { tokens: 11, window: null },
        },
        { type: 'done', reason: 'completed' },
      ]);

      expect(local.requests).toHaveLength(2);
      const [first, second] = local.requests;
      expect(first.authorization).toBe(`Bearer ${KEY}`);
      // OpenAI's API on a key carries none of what ChatGPT's backend requires.
      expect(first.headers['chatgpt-account-id']).toBeUndefined();
      expect(first.body).not.toHaveProperty('store');
      // Both steps of the turn name the conversation, so they reach the server that cached its prefix.
      for (const sent of local.requests) {
        expect(sent.body.prompt_cache_key).toBe('conversation-placeholder');
      }
      expect(first.body).toMatchObject({
        model: 'model-placeholder',
        instructions: 'You are a bot.',
        reasoning: { effort: 'low' },
        tools: [
          { type: 'function', name: 'get_time', strict: false, parameters: { type: 'object' } },
        ],
        input: [
          { role: 'user', content: 'Hi' },
          { role: 'assistant', content: [{ type: 'output_text', text: 'Hello.' }] },
          { role: 'user', content: 'What time is it?' },
        ],
      });
      expect(second.body.input).toContainEqual(
        expect.objectContaining({
          type: 'function_call_output',
          call_id: 'call_1',
          output: 'clock broken',
        }),
      );
    },
    TURN_MS,
  );

  // A screenshot a tool answers with must go back to the model as an image
  // part of that call's output, through the real SDK's own serialising, and
  // the stored output must be its words, never the image's bytes.
  it(
    'sends the images a tool answers with as parts of its output, and reports only its words',
    async () => {
      const events: BotEngineEvent[] = [];
      for await (const event of new OpenAiBotEngine().run({
        provider: 'openai',
        apiKey: KEY,
        baseUrl: local.baseUrl,
        model: 'model-placeholder',
        systemPrompt: 'You are a bot.',
        history: [],
        message: 'What is on the screen?',
        tools: [
          {
            name: 'get_time',
            description: 'Looks at the screen',
            inputSchema: { type: 'object', properties: { zone: { type: 'string' } } },
            run: async () => ({
              content: 'The screen.',
              images: [{ mimeType: 'image/jpeg', data: 'c2NyZWVu' }],
            }),
          },
        ],
        signal: AbortSignal.timeout(20_000),
        scratchDir: '/unused',
      })) {
        events.push(event);
      }

      expect(events.at(-1)).toEqual({ type: 'done', reason: 'completed' });
      expect(events).toContainEqual({
        type: 'tool.finished',
        callId: 'call_1',
        name: 'get_time',
        output: 'The screen.',
        isError: false,
      });
      expect(local.requests[1]?.body.input).toContainEqual(
        expect.objectContaining({
          type: 'function_call_output',
          call_id: 'call_1',
          output: [
            { type: 'input_text', text: 'The screen.' },
            expect.objectContaining({
              type: 'input_image',
              image_url: 'data:image/jpeg;base64,c2NyZWVu',
            }),
          ],
        }),
      );
    },
    TURN_MS,
  );

  it(
    'hands the model what the person sent meanwhile with the next tool result, once',
    async () => {
      const sent = [[{ id: 'message-1', text: 'Use Tokyo time instead.' }], []];
      let asks = 0;
      const events: BotEngineEvent[] = [];
      for await (const event of new OpenAiBotEngine().run({
        provider: 'openai',
        apiKey: KEY,
        baseUrl: local.baseUrl,
        model: 'model-placeholder',
        systemPrompt: 'You are a bot.',
        history: [],
        message: 'What time is it?',
        tools: [
          {
            name: 'get_time',
            description: 'The time',
            inputSchema: { type: 'object', properties: { zone: { type: 'string' } } },
            run: async () => ({ content: '13:37 UTC' }),
          },
        ],
        steering: {
          take: async () => {
            asks += 1;
            return sent.shift() ?? [];
          },
        },
        signal: AbortSignal.timeout(20_000),
        scratchDir: '/unused',
      })) {
        events.push(event);
      }

      const steers = [{ id: 'message-1', text: 'Use Tokyo time instead.' }];
      // The tool's own output on its line, the delivery right after it.
      expect(events.slice(0, 3)).toEqual([
        { type: 'tool.started', callId: 'call_1', name: 'get_time', input: { zone: 'UTC' } },
        {
          type: 'tool.finished',
          callId: 'call_1',
          name: 'get_time',
          output: '13:37 UTC',
          isError: false,
        },
        { type: 'steered', callId: 'call_1', steers },
      ]);
      expect(asks).toBe(1);
      // What the model read: the result, then the message, marked as the person's.
      expect(local.requests[1]?.body.input).toContainEqual(
        expect.objectContaining({
          type: 'function_call_output',
          call_id: 'call_1',
          output: `13:37 UTC${steerNote(steers)}`,
        }),
      );
      expect(steerNote(steers)).toContain('Use Tokyo time instead.');
    },
    TURN_MS,
  );

  it(
    "runs a chatgpt turn on the sign-in's token, with what ChatGPT's backend requires",
    async () => {
      const events: BotEngineEvent[] = [];
      for await (const event of new ChatgptBotEngine().run({
        provider: 'chatgpt',
        apiKey: KEY,
        accountId: 'account-placeholder',
        baseUrl: local.baseUrl,
        model: 'model-placeholder',
        cacheKey: 'conversation-placeholder',
        systemPrompt: 'You are a bot.',
        history: [],
        message: 'What time is it?',
        tools: [
          {
            name: 'get_time',
            description: 'The time',
            inputSchema: { type: 'object', properties: { zone: { type: 'string' } } },
            run: async () => ({ content: '13:37' }),
          },
        ],
        signal: AbortSignal.timeout(20_000),
        scratchDir: '/unused',
      })) {
        events.push(event);
      }

      expect(events.at(-1)).toEqual({ type: 'done', reason: 'completed' });
      // The subscription's windows as the last answer said them.
      expect(events.find((event) => event.type === 'usage')).toMatchObject({
        limits: {
          fiveHour: { usedPercent: 20.5, resetsAt: new Date(1_793_040_000_000) },
          sevenDay: { usedPercent: 20, resetsAt: null },
        },
      });
      expect(local.requests).toHaveLength(2);
      for (const sent of local.requests) {
        expect(sent.url).toBe('/v1/responses');
        expect(sent.authorization).toBe(`Bearer ${KEY}`);
        expect(sent.headers['chatgpt-account-id']).toBe('account-placeholder');
        expect(sent.headers['openai-beta']).toBe('responses=experimental');
        expect(sent.headers.originator).toBe('oppenheimer');
        expect(sent.body).toMatchObject({
          instructions: 'You are a bot.',
          stream: true,
          store: false,
          include: ['reasoning.encrypted_content'],
          // Beside what the backend requires, not in place of it.
          prompt_cache_key: 'conversation-placeholder',
        });
        expect(sent.body).not.toHaveProperty('extraHeaders');
        expect(sent.body).not.toHaveProperty('extra_headers');
      }
    },
    TURN_MS,
  );

  // What breaks this: an Agents SDK whose usage schema takes only numbers in
  // `input_tokens_details`. ChatGPT's Codex backend now nests an object there
  // (`cache_write_tokens_details`), and the SDK's own validation of the
  // response threw, so every subscription turn failed after its answer had
  // streamed (OPPENHEIMER-API-4, after #855).
  it(
    'completes a chatgpt turn whose usage nests an object in its input token details',
    async () => {
      const nested = {
        ...usage,
        input_tokens_details: {
          cached_tokens: 4,
          cache_write_tokens: 5,
          cache_write_tokens_details: { ephemeral_5m_input_tokens: 7 },
        },
      };
      local.replies = [
        streamOf(
          'resp_n',
          {
            type: 'message',
            id: 'msg_n',
            role: 'assistant',
            status: 'completed',
            content: [{ type: 'output_text', text: 'Hello.', annotations: [] }],
          },
          ['Hello.'],
          nested,
        ),
      ];
      const events: BotEngineEvent[] = [];
      for await (const event of new ChatgptBotEngine().run({
        provider: 'chatgpt',
        apiKey: KEY,
        accountId: 'account-placeholder',
        baseUrl: local.baseUrl,
        model: 'model-placeholder',
        systemPrompt: 'You are a bot.',
        history: [],
        message: 'Hi',
        tools: [],
        signal: AbortSignal.timeout(20_000),
        scratchDir: '/unused',
      })) {
        events.push(event);
      }

      expect(events).toContainEqual({ type: 'text.done', text: 'Hello.' });
      expect(events.find((event) => event.type === 'usage')).toMatchObject({
        inputTokens: 11,
        outputTokens: 3,
        cacheReadTokens: 4,
        // Charged at a rate of its own; regression: counted as plain input.
        cacheWriteTokens: 5,
      });
      expect(events.at(-1)).toEqual({ type: 'done', reason: 'completed' });
    },
    TURN_MS,
  );

  // What breaks this: reading a failure's kind only from the HTTP status.
  // A stream the provider opened with a 200 and then failed carries none, so
  // OpenAI's own outage ("An error occurred while processing your request")
  // read as `other`: the chat could not say a retry may help, and every one
  // was reported as ours to fix (OPPENHEIMER-API-4).
  it.each([
    [
      'an error event',
      { type: 'error', code: 'server_error', message: PROCESSING_ERROR, param: null },
    ],
    [
      'a failed response',
      {
        type: 'response.failed',
        response: {
          ...failedResponse,
          error: { code: 'server_error', message: PROCESSING_ERROR },
        },
      },
    ],
  ])(
    'reads a stream the provider failed with %s as the provider unavailable',
    async (_, end) => {
      local.replies = [sse([started, end])];
      const events: BotEngineEvent[] = [];
      for await (const event of new OpenAiBotEngine().run({
        provider: 'openai',
        apiKey: KEY,
        baseUrl: local.baseUrl,
        model: 'model-placeholder',
        systemPrompt: 'You are a bot.',
        history: [],
        message: 'Hi',
        tools: [],
        signal: AbortSignal.timeout(20_000),
        scratchDir: '/unused',
      })) {
        events.push(event);
      }

      expect(events.at(-1)).toEqual({
        type: 'done',
        reason: 'failed',
        error: PROCESSING_ERROR,
        failure: 'unavailable',
      });
    },
    TURN_MS,
  );

  // What breaks this: knowing only the public API's `server_error`. ChatGPT's
  // Codex backend says it is overloaded with a `response.failed` whose code is
  // `server_is_overloaded` (the Codex CLI reads it the same way), so a
  // subscription turn that met it read as `other` and was reported as ours to
  // fix (OPPENHEIMER-API-4, after #818).
  it(
    'reads a chatgpt stream the backend failed as overloaded as the provider unavailable',
    async () => {
      const overloaded = 'The servers are overloaded right now (a placeholder of their words).';
      local.replies = [
        sse([
          started,
          {
            type: 'response.failed',
            response: {
              ...failedResponse,
              error: { code: 'server_is_overloaded', message: overloaded },
            },
          },
        ]),
      ];
      const events: BotEngineEvent[] = [];
      for await (const event of new ChatgptBotEngine().run({
        provider: 'chatgpt',
        apiKey: KEY,
        accountId: 'account-placeholder',
        baseUrl: local.baseUrl,
        model: 'model-placeholder',
        systemPrompt: 'You are a bot.',
        history: [],
        message: 'Hi',
        tools: [],
        signal: AbortSignal.timeout(20_000),
        scratchDir: '/unused',
      })) {
        events.push(event);
      }

      expect(events.at(-1)).toEqual({
        type: 'done',
        reason: 'failed',
        error: overloaded,
        failure: 'unavailable',
      });
    },
    TURN_MS,
  );

  // What breaks this: a failure OpenAI names after it opened the stream, whose
  // error has a code and no HTTP status. It read as `other`: the chat offered to
  // send a refused message again, a spent key did not hand over to the next, and
  // each one was reported as ours to fix (OPPENHEIMER-API-4).
  it.each([
    ['cyber_policy', { failure: 'refused' }],
    ['bio_policy', { failure: 'refused' }],
    ['misalignment_policy_violation', { failure: 'refused' }],
    ['image_content_policy_violation', { failure: 'refused' }],
    ['image_too_large', { failure: 'refused' }],
    ['invalid_prompt', { failure: 'refused' }],
    ['insufficient_quota', { failure: 'usage_limit' }],
    ['context_length_exceeded', { failure: 'context' }],
    ['rate_limit_exceeded', { failure: 'rate_limit', rateLimit: { resetAt: null } }],
    ['slow_down', { failure: 'rate_limit', rateLimit: { resetAt: null } }],
    ['overloaded_error', { failure: 'unavailable' }],
    ['invalid_api_key', { failure: 'credential' }],
    // A code we do not know leaves it to the error's type.
    ['a_new_code', { failure: 'rate_limit', rateLimit: { resetAt: null } }, 'rate_limit_error'],
  ])(
    'reads a chatgpt stream the backend failed with %s by its code',
    async (code, kind, type?: string) => {
      const flagged = 'This content was flagged (a placeholder of their words).';
      local.replies = [
        sse([
          started,
          {
            type: 'response.failed',
            response: { ...failedResponse, error: { code, type, message: flagged } },
          },
        ]),
      ];
      const events: BotEngineEvent[] = [];
      for await (const event of new ChatgptBotEngine().run({
        provider: 'chatgpt',
        apiKey: KEY,
        accountId: 'account-placeholder',
        baseUrl: local.baseUrl,
        model: 'model-placeholder',
        systemPrompt: 'You are a bot.',
        history: [],
        message: 'Hi',
        tools: [],
        signal: AbortSignal.timeout(20_000),
        scratchDir: '/unused',
      })) {
        events.push(event);
      }

      expect(events.at(-1)).toEqual({
        type: 'done',
        reason: 'failed',
        error: flagged,
        ...kind,
      });
    },
    TURN_MS,
  );

  it('fails a chatgpt turn that names no account, without calling the backend', async () => {
    const events: BotEngineEvent[] = [];
    for await (const event of new ChatgptBotEngine().run({
      provider: 'chatgpt',
      apiKey: KEY,
      baseUrl: local.baseUrl,
      model: 'model-placeholder',
      systemPrompt: 'You are a bot.',
      history: [],
      message: 'Hi',
      tools: [],
      signal: AbortSignal.timeout(20_000),
      scratchDir: '/unused',
    })) {
      events.push(event);
    }

    expect(events).toEqual([
      {
        type: 'done',
        reason: 'failed',
        error: 'A ChatGPT turn needs the account it acts for',
        failure: 'credential',
      },
    ]);
    expect(local.requests).toHaveLength(0);
  });
});
