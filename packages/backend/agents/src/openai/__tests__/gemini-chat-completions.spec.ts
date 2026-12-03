/**
 * The Gemini engine through the real Agents SDK, against a local server
 * that speaks Chat Completions' stream, as the Gemini API's
 * OpenAI-compatible endpoint does. What the scripted spec cannot see: that
 * the SDK in Chat Completions mode sends the turn to `/chat/completions`
 * with the key, the effort as `reasoning_effort` and no cache key, runs our
 * tool and sends its output back as a `tool` message, and that the stream
 * comes out as the engine's events, usage included; and that the thought
 * signature Gemini puts on a tool call goes back on that call, which the
 * SDK's stream alone drops.
 */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { BotEngineEvent } from '../../bot-engine';
import { GeminiBotEngine } from '../gemini-bot-engine';

const KEY = 'gemini-key-placeholder-0123456789';

/**
 * The SDK's cold import, paid once in `beforeAll`: under a parallel run it can
 * take longer than a turn's own abort signal.
 */
const SDK_IMPORT_MS = 120_000;
const TURN_MS = 30_000;

beforeAll(async () => {
  await Promise.all([import('@openai/agents'), import('openai')]);
}, SDK_IMPORT_MS);

type ChatRequest = { url?: string; authorization?: string; body: Record<string, unknown> };

/** Chunks as the SSE body Chat Completions streams them in, ending in usage and `[DONE]`. */
function stream(id: string, deltas: Record<string, unknown>[], finish: string): string {
  const chunk = (choices: unknown[], extra: Record<string, unknown> = {}) =>
    `data: ${JSON.stringify({ id, object: 'chat.completion.chunk', created: 0, model: 'model-placeholder', choices, ...extra })}\n\n`;
  return [
    ...deltas.map((delta) => chunk([{ index: 0, delta, finish_reason: null }])),
    chunk([{ index: 0, delta: {}, finish_reason: finish }]),
    chunk([], { usage: { prompt_tokens: 11, completion_tokens: 3, total_tokens: 14 } }),
    'data: [DONE]\n\n',
  ].join('');
}

const callTool = stream(
  'c1',
  [
    {
      role: 'assistant',
      tool_calls: [
        {
          index: 0,
          id: 'call_1',
          type: 'function',
          function: { name: 'get_time', arguments: '{"zone":"UTC"}' },
          extra_content: { google: { thought_signature: 'signature-placeholder' } },
        },
      ],
    },
  ],
  'tool_calls',
);
const answer = stream(
  'c2',
  [{ role: 'assistant', content: 'It is ' }, { content: '13:37.' }],
  'stop',
);

let server: Server;
let baseUrl: string;
let requests: ChatRequest[];
let replies: string[];

beforeEach(async () => {
  requests = [];
  replies = [callTool, answer];
  server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', () => {
      requests.push({
        url: req.url,
        authorization: req.headers.authorization,
        body: JSON.parse(body),
      });
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end(replies.shift());
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1beta/openai/`;
});

afterEach(async () => {
  await new Promise((resolve) => server.close(resolve));
});

describe('GeminiBotEngine on the Agents SDK', () => {
  // What breaks this: the engine left in Responses mode, which the Gemini
  // API does not serve, so every Gemini turn fails on its first request.
  it(
    'runs a turn over Chat Completions: the tool’s output goes back and the answer streams',
    async () => {
      const events: BotEngineEvent[] = [];
      for await (const event of new GeminiBotEngine().run({
        provider: 'gemini',
        apiKey: KEY,
        baseUrl,
        model: 'model-placeholder',
        effort: 'medium',
        cacheKey: 'conversation-placeholder',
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
        signal: AbortSignal.timeout(20_000),
        scratchDir: '/unused',
      })) {
        events.push(event);
      }

      expect(requests).toHaveLength(2);
      for (const request of requests) {
        expect(request.url).toBe('/v1beta/openai/chat/completions');
        expect(request.authorization).toBe(`Bearer ${KEY}`);
        expect(request.body).toMatchObject({
          model: 'model-placeholder',
          reasoning_effort: 'medium',
        });
        expect(request.body).not.toHaveProperty('prompt_cache_key');
      }
      // Gemini refuses the step after a tool call whose signature did not come back.
      const replayed = (
        requests[1].body.messages as { role: string; tool_calls?: unknown[] }[]
      ).find((message) => message.role === 'assistant' && message.tool_calls);
      expect(replayed?.tool_calls).toEqual([
        expect.objectContaining({
          id: 'call_1',
          extra_content: { google: { thought_signature: 'signature-placeholder' } },
        }),
      ]);
      expect(requests[1].body.messages).toContainEqual({
        role: 'tool',
        tool_call_id: 'call_1',
        content: '13:37 UTC',
      });
      const text = events
        .filter((event) => event.type === 'text.delta')
        .map((event) => (event as { text: string }).text)
        .join('');
      expect(text).toBe('It is 13:37.');
      expect(events).toContainEqual(expect.objectContaining({ type: 'usage', outputTokens: 6 }));
      expect(events.at(-1)).toEqual({ type: 'done', reason: 'completed' });
    },
    TURN_MS,
  );
});
