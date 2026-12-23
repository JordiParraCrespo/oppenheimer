/**
 * What each adapter sends for one conversation, read off the request a
 * provider on localhost received: the turn's history in the wire's own
 * shape (tool results answering their calls, images, reasoning sent back
 * only to the wire that wrote it), the key where the provider reads it,
 * and the registry's endpoint and refusals. How the answers are read is
 * `model-provider.contract.spec.ts`.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { ModelProvider, ModelRequest } from '../model.types.js';
import { createModelProvider, type ModelProviderSettings } from '../model-registry.js';
import { fixture, RecordedServer } from './recorded-server.spec-support.js';

const KEY = 'sk-test-key-1234567890';
const PNG = { type: 'image', mimeType: 'image/png', data: 'iVBORw0KGgo=' } as const;

const CONVERSATION: ModelRequest = {
  model: 'test-model',
  system: 'You are a bot.',
  effort: 'max',
  cacheKey: 'chat-42',
  messages: [
    { role: 'user', content: [{ type: 'text', text: 'Weather in Paris and Rome?' }, PNG] },
    {
      role: 'assistant',
      content: [
        {
          type: 'thinking',
          text: 'Two cities.',
          replay: { wire: 'anthropic-messages', data: '{"signature":"sig-a"}' },
        },
        {
          type: 'thinking',
          text: '',
          replay: {
            wire: 'openai-responses',
            data: '{"type":"reasoning","id":"rs_1","summary":[],"encrypted_content":"enc"}',
          },
        },
        { type: 'text', text: 'Checking both.' },
        { type: 'tool_call', id: 'call_paris', name: 'get_weather', input: { city: 'Paris' } },
        {
          type: 'tool_call',
          id: 'call_rome',
          name: 'get_weather',
          input: { city: 'Rome' },
          replay: {
            wire: 'openai-chat-completions',
            data: '{"google":{"thought_signature":"ts"}}',
          },
        },
      ],
    },
    {
      role: 'tool',
      callId: 'call_paris',
      name: 'get_weather',
      content: [{ type: 'text', text: '18°C' }],
    },
    {
      role: 'tool',
      callId: 'call_rome',
      name: 'get_weather',
      content: [{ type: 'text', text: 'offline' }, PNG],
      isError: true,
    },
    { role: 'user', content: [{ type: 'text', text: 'Also Madrid.' }] },
  ],
  tools: [{ name: 'get_weather', description: 'Weather now.', inputSchema: { type: 'object' } }],
};

const server = new RecordedServer();
let baseUrl = '';
beforeAll(async () => {
  baseUrl = await server.start();
});
afterAll(() => server.stop());
beforeEach(() => {
  server.received.length = 0;
});

async function send(
  settings: Omit<ModelProviderSettings, 'baseUrl'>,
  wire: string,
  request = CONVERSATION,
) {
  server.answer({ body: fixture(wire, 'text') });
  const provider: ModelProvider = createModelProvider({ ...settings, baseUrl });
  for await (const _ of provider.stream(request, new AbortController().signal)) {
    // drained
  }
  const [received] = server.received;
  if (!received) throw new Error('nothing reached the server');
  return received;
}

describe('Anthropic Messages', () => {
  it('sends the conversation as alternating messages with every tool result in one user message', async () => {
    const { url, headers, body } = await send(
      { provider: 'anthropic', apiKey: KEY },
      'anthropic-messages',
    );
    expect(url).toBe('/v1/messages');
    expect(headers['x-api-key']).toBe(KEY);
    expect(headers['anthropic-version']).toBe('2023-06-01');
    expect(body).toMatchObject({
      model: 'test-model',
      stream: true,
      output_config: { effort: 'max' },
    });
    const messages = body.messages as { role: string; content: Record<string, unknown>[] }[];
    expect(messages.map((message) => message.role)).toEqual(['user', 'assistant', 'user', 'user']);
    expect(messages[0]?.content[1]).toEqual({
      type: 'image',
      source: { type: 'base64', media_type: 'image/png', data: PNG.data },
    });
    expect(messages[1]?.content).toEqual([
      { type: 'thinking', thinking: 'Two cities.', signature: 'sig-a' },
      { type: 'text', text: 'Checking both.' },
      { type: 'tool_use', id: 'call_paris', name: 'get_weather', input: { city: 'Paris' } },
      { type: 'tool_use', id: 'call_rome', name: 'get_weather', input: { city: 'Rome' } },
    ]);
    expect(messages[2]?.content.map((block) => [block.tool_use_id, block.is_error])).toEqual([
      ['call_paris', undefined],
      ['call_rome', true],
    ]);
  });

  it('marks the system prompt and the last message for the prompt cache', async () => {
    const { body } = await send({ provider: 'anthropic', apiKey: KEY }, 'anthropic-messages');
    expect(body.system).toEqual([
      { type: 'text', text: 'You are a bot.', cache_control: { type: 'ephemeral' } },
    ]);
    const messages = body.messages as { content: Record<string, unknown>[] }[];
    const marked = messages
      .flatMap((message) => message.content)
      .filter((block) => block.cache_control);
    expect(marked).toEqual([
      { type: 'text', text: 'Also Madrid.', cache_control: { type: 'ephemeral' } },
    ]);
  });

  it('sends a tool result whose output is blank without a text block, which the API refuses', async () => {
    const { body } = await send({ provider: 'anthropic', apiKey: KEY }, 'anthropic-messages', {
      ...CONVERSATION,
      messages: [
        ...CONVERSATION.messages.slice(0, 2),
        {
          role: 'tool',
          callId: 'call_paris',
          name: 'get_weather',
          content: [{ type: 'text', text: '\n' }],
        },
        {
          role: 'tool',
          callId: 'call_rome',
          name: 'get_weather',
          content: [{ type: 'text', text: 'rain' }],
        },
      ],
    });
    const messages = body.messages as { content: Record<string, unknown>[] }[];
    const results = messages.at(-1)?.content ?? [];
    expect(results[0]).toEqual({ type: 'tool_result', tool_use_id: 'call_paris' });
    expect(JSON.stringify(body)).not.toContain('"text":"\\n"');
  });

  it("sends GLM's key as a bearer token to z.ai, never as Anthropic's header", async () => {
    const { headers } = await send({ provider: 'glm', apiKey: KEY }, 'anthropic-messages');
    expect(headers.authorization).toBe(`Bearer ${KEY}`);
    expect(headers['x-api-key']).toBeUndefined();
  });
});

describe('OpenAI Responses', () => {
  it('sends the conversation as input items, nothing stored, with the reasoning it returned', async () => {
    const { url, headers, body } = await send(
      { provider: 'openai', apiKey: KEY },
      'openai-responses',
    );
    expect(url).toBe('/responses');
    expect(headers.authorization).toBe(`Bearer ${KEY}`);
    expect(body).toMatchObject({
      instructions: 'You are a bot.',
      store: false,
      include: ['reasoning.encrypted_content'],
      reasoning: { effort: 'max', summary: 'auto' },
      prompt_cache_key: 'chat-42',
    });
    expect(body.input).toEqual([
      {
        role: 'user',
        content: [
          { type: 'input_text', text: 'Weather in Paris and Rome?' },
          { type: 'input_image', image_url: `data:image/png;base64,${PNG.data}` },
        ],
      },
      { type: 'reasoning', id: 'rs_1', summary: [], encrypted_content: 'enc' },
      {
        type: 'message',
        role: 'assistant',
        content: [{ type: 'output_text', text: 'Checking both.' }],
      },
      {
        type: 'function_call',
        call_id: 'call_paris',
        name: 'get_weather',
        arguments: '{"city":"Paris"}',
      },
      {
        type: 'function_call',
        call_id: 'call_rome',
        name: 'get_weather',
        arguments: '{"city":"Rome"}',
      },
      { type: 'function_call_output', call_id: 'call_paris', output: '18°C' },
      {
        type: 'function_call_output',
        call_id: 'call_rome',
        output: [
          { type: 'input_text', text: 'offline' },
          { type: 'input_image', image_url: `data:image/png;base64,${PNG.data}` },
        ],
      },
      { role: 'user', content: [{ type: 'input_text', text: 'Also Madrid.' }] },
    ]);
  });

  it("names ChatGPT's account and Oppenheimer as the client on a subscription sign-in", async () => {
    const { url, headers } = await send(
      { provider: 'chatgpt', apiKey: KEY, accountId: 'acct-1' },
      'openai-responses',
    );
    expect(url).toBe('/responses');
    expect(headers).toMatchObject({ 'chatgpt-account-id': 'acct-1', originator: 'oppenheimer' });
  });
});

describe('OpenAI Chat Completions', () => {
  it('sends tool results as tool messages and their images after them, with the thought signature back on its call', async () => {
    const { url, body } = await send(
      { provider: 'gemini', apiKey: KEY },
      'openai-chat-completions',
    );
    expect(url).toBe('/chat/completions');
    expect(body).toMatchObject({
      reasoning_effort: 'xhigh',
      stream_options: { include_usage: true },
    });
    const messages = body.messages as Record<string, unknown>[];
    expect(messages.map((message) => message.role)).toEqual([
      'system',
      'user',
      'assistant',
      'tool',
      'tool',
      'user',
      'user',
    ]);
    expect(messages[2]).toEqual({
      role: 'assistant',
      content: 'Checking both.',
      tool_calls: [
        {
          id: 'call_paris',
          type: 'function',
          function: { name: 'get_weather', arguments: '{"city":"Paris"}' },
        },
        {
          id: 'call_rome',
          type: 'function',
          function: { name: 'get_weather', arguments: '{"city":"Rome"}' },
          extra_content: { google: { thought_signature: 'ts' } },
        },
      ],
    });
    expect(messages[4]).toEqual({ role: 'tool', tool_call_id: 'call_rome', content: 'offline' });
    expect(messages[5]).toEqual({
      role: 'user',
      content: [{ type: 'image_url', image_url: { url: `data:image/png;base64,${PNG.data}` } }],
    });
  });
});

describe('effort and the system prompt, on every wire', () => {
  it.each([
    ['anthropic', 'anthropic-messages', 'max', ['output_config', 'effort'], 'max'],
    ['glm', 'anthropic-messages', 'xhigh', ['output_config', 'effort'], 'high'],
    ['deepseek', 'anthropic-messages', 'medium', ['output_config', 'effort'], 'low'],
    ['openai', 'openai-responses', 'max', ['reasoning', 'effort'], 'max'],
    ['xai', 'openai-responses', 'max', ['reasoning', 'effort'], 'xhigh'],
    ['gemini', 'openai-chat-completions', 'max', ['reasoning_effort'], 'xhigh'],
  ] as const)(
    'sends %s (%s) the highest effort it takes at or below %s',
    async (provider, wire, asked, path, sent) => {
      const { body } = await send({ provider, apiKey: KEY }, wire, {
        ...CONVERSATION,
        effort: asked,
      });
      let value: unknown = body;
      for (const key of path) value = (value as Record<string, unknown>)[key];
      expect(value).toBe(sent);
    },
  );

  it.each([
    ['anthropic', 'anthropic-messages', 'system'],
    ['openai', 'openai-responses', 'instructions'],
  ] as const)(
    'leaves a blank system prompt out of %s, which refuses an empty one',
    async (provider, wire, field) => {
      const { body } = await send({ provider, apiKey: KEY }, wire, {
        ...CONVERSATION,
        system: ' ',
      });
      expect(body).not.toHaveProperty(field);
    },
  );

  it('sends Gemini no system message for a blank system prompt', async () => {
    const { body } = await send({ provider: 'gemini', apiKey: KEY }, 'openai-chat-completions', {
      ...CONVERSATION,
      system: '',
    });
    expect((body.messages as { role: string }[])[0]?.role).toBe('user');
  });
});

describe('the registry', () => {
  it('refuses a Claude subscription token, which only the Claude Agent SDK engine may use', () => {
    expect(() =>
      createModelProvider({ provider: 'anthropic', apiKey: 'sk-ant-oat01-abc' }),
    ).toThrow(expect.objectContaining({ kind: 'auth' }));
  });

  it('refuses a ChatGPT sign-in that names no account', () => {
    expect(() => createModelProvider({ provider: 'chatgpt', apiKey: KEY })).toThrow(
      expect.objectContaining({ kind: 'auth' }),
    );
  });

  it.each([
    ['anthropic', 'anthropic-messages', true],
    ['glm', 'anthropic-messages', false],
    ['deepseek', 'anthropic-messages', false],
    ['openai', 'openai-responses', true],
    ['xai', 'openai-responses', true],
    ['gemini', 'openai-chat-completions', true],
  ] as const)('puts %s on the %s adapter, images %s', (provider, wire, images) => {
    const built = createModelProvider({ provider, apiKey: KEY });
    expect(built).toMatchObject({ id: provider, wire });
    expect(built.capabilities('test-model').images).toBe(images);
  });
});
