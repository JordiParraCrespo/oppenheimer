/**
 * One bot turn, two hosts: the API (its metered engine and the own-loop
 * adapter, resolved from Nest, over HTTP to a model on localhost) and a
 * standalone Node process on the SDK alone (`standalone-bot-turn.spec-support.ts`, its
 * model in memory). Both must report the same events in the same order: the
 * tools' outcomes, usage, a refusal, a failure and Stop. The loop's own
 * decisions are `@oppenheimer/agents-sdk`'s specs, and the port's
 * mapping `@oppenheimer/backend-agents`'s.
 */
import { spawn } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { json } from 'node:stream/consumers';
import { Test } from '@nestjs/testing';
import { type BotEngine, type BotEngineEvent, createBotEngine } from '@oppenheimer/backend-agents';
import { createMetricsProvider, Duration, MetricsModule, Time } from '@oppenheimer/backend-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  headersOf,
  type Reply,
  type Scenario,
  type StandaloneRun,
} from '../../__tests__/standalone-bot-turn.spec-support';
import {
  BotEngineMetrics,
  INNER_BOT_ENGINE,
  MeteredBotEngine,
} from '../metered-bot-engine.adapter';
import { OwnLoopBotEngine } from '../own-loop-bot-engine.adapter';

const KEY = 'sk-parity-key-1234567890';
const RESETS_AT = Time.fromEpochMilliseconds(Math.ceil(Date.now() / 1_000) * 1_000)
  .add(Duration.hours(1))
  .toDate();

/** A turn, and the events every host of it must report. */
type Played = Scenario & { expected: unknown[] };

/** An Anthropic Messages answer: text, then tool calls. */
function answer(
  text: string,
  calls: { id: string; name: string; input: unknown }[] = [],
  stop = calls.length > 0 ? 'tool_use' : 'end_turn',
): Reply {
  const blocks = [
    ...(text
      ? [
          {
            content_block: { type: 'text', text: '' },
            delta: { type: 'text_delta', text },
          },
        ]
      : []),
    ...calls.map(({ input, ...call }) => ({
      content_block: { type: 'tool_use', ...call, input: {} },
      delta: { type: 'input_json_delta', partial_json: JSON.stringify(input) },
    })),
  ];
  return {
    events: [
      {
        type: 'message_start',
        message: {
          usage: { input_tokens: 20, cache_read_input_tokens: 10, output_tokens: 0 },
        },
      },
      ...blocks.flatMap(({ content_block, delta }, index) => [
        { type: 'content_block_start', index, content_block },
        { type: 'content_block_delta', index, delta },
        { type: 'content_block_stop', index },
      ]),
      { type: 'message_delta', delta: { stop_reason: stop }, usage: { output_tokens: 7 } },
      { type: 'message_stop' },
    ],
  } as Reply;
}

function scenario(overrides: Pick<Played, 'replies' | 'expected'> & Partial<Played>): Played {
  return {
    turn: {
      model: 'test-model',
      systemPrompt: 'You are a bot.',
      history: [
        { role: 'user', text: 'Earlier question' },
        { role: 'assistant', text: 'Earlier answer' },
      ],
      message: 'What is the weather in Paris?',
      contextWindow: 200_000,
    },
    account: { provider: 'glm', apiKey: KEY },
    tools: [weather, broken],
    ...overrides,
  };
}

const weather: Scenario['tools'][number] = {
  name: 'get_weather',
  description: 'Weather now in one city.',
  inputSchema: { type: 'object' },
  readOnly: true,
  result: { content: `18°C, asked with ${KEY}`, data: { source: 'memory' } },
};
const broken: Scenario['tools'][number] = {
  name: 'send_mail',
  description: 'Sends a mail.',
  inputSchema: { type: 'object' },
  throws: 'The mail server is down.',
};
const weatherCall = { id: 'c1', name: 'get_weather', input: { city: 'Paris' } };
const weatherStarted = {
  type: 'tool.started',
  callId: 'c1',
  name: 'get_weather',
  input: { city: 'Paris' },
};
const weatherFinished = {
  type: 'tool.finished',
  callId: 'c1',
  name: 'get_weather',
  output: '18°C, asked with [redacted]',
  isError: false,
  data: { source: 'memory' },
};
const usage = (calls: number) => ({
  type: 'usage',
  inputTokens: 30 * calls,
  outputTokens: 7 * calls,
  cacheReadTokens: 10 * calls,
  cacheWriteTokens: 0,
  context: { tokens: 30, window: 200_000 },
});

const SCENARIOS: Record<string, Played> = {
  'a tool round, its data handed back and the key redacted': scenario({
    replies: [answer('Checking.', [weatherCall]), answer('It is 18°C.')],
    expected: [
      { type: 'text.delta', text: 'Checking.' },
      { type: 'working' },
      { type: 'text.done', text: 'Checking.' },
      weatherStarted,
      weatherFinished,
      { type: 'text.delta', text: 'It is 18°C.' },
      { type: 'text.done', text: 'It is 18°C.' },
      usage(2),
      { type: 'done', reason: 'completed' },
    ],
  }),
  'a tool that throws and one nobody has, as errors the model reads': scenario({
    replies: [
      answer('', [
        { id: 'c1', name: 'send_mail', input: {} },
        { id: 'c2', name: 'fly', input: {} },
      ]),
      answer('I could not.'),
    ],
    expected: [
      { type: 'working' },
      { type: 'tool.started', callId: 'c1', name: 'send_mail', input: {} },
      {
        type: 'tool.finished',
        callId: 'c1',
        name: 'send_mail',
        output: 'The mail server is down.',
        isError: true,
      },
      { type: 'tool.started', callId: 'c2', name: 'fly', input: {} },
      {
        type: 'tool.finished',
        callId: 'c2',
        name: 'fly',
        output: 'There is no tool named fly. Call one of the tools you were given.',
        isError: true,
      },
      { type: 'text.delta', text: 'I could not.' },
      { type: 'text.done', text: 'I could not.' },
      usage(2),
      { type: 'done', reason: 'completed' },
    ],
  }),
  'a message sent meanwhile, taken after the call': scenario({
    steers: [[{ id: 'm1', text: 'Rome, not Paris.' }]],
    replies: [answer('', [weatherCall]), answer('Rome it is.')],
    expected: [
      { type: 'working' },
      weatherStarted,
      weatherFinished,
      { type: 'steered', callId: 'c1', steers: [{ id: 'm1', text: 'Rome, not Paris.' }] },
      { type: 'text.delta', text: 'Rome it is.' },
      { type: 'text.done', text: 'Rome it is.' },
      usage(2),
      { type: 'done', reason: 'completed' },
    ],
  }),
  'Stop while the model writes, with no usage': scenario({
    stopOn: 'text.delta',
    replies: [{ events: answer('Checking.').events?.slice(0, 3), hold: true }],
    expected: [
      { type: 'text.delta', text: 'Checking.' },
      { type: 'done', reason: 'cancelled' },
    ],
  }),
  'Stop as a tool starts, with no result for it': scenario({
    stopOn: 'tool.started',
    replies: [answer('', [weatherCall])],
    expected: [{ type: 'working' }, weatherStarted, { type: 'done', reason: 'cancelled' }],
  }),
  'the step limit': scenario({
    turn: { model: 'test-model', systemPrompt: '', history: [], message: 'Go', maxSteps: 1 },
    replies: [answer('', [weatherCall])],
    expected: [
      { type: 'working' },
      weatherStarted,
      weatherFinished,
      { ...usage(1), context: { tokens: 30, window: null } },
      { type: 'done', reason: 'max_steps' },
    ],
  }),
  'a refusal, after the words before it': scenario({
    replies: [answer('I can’t.', [], 'refusal')],
    expected: [
      { type: 'text.delta', text: 'I can’t.' },
      { type: 'text.done', text: 'I can’t.' },
      usage(1),
      {
        type: 'done',
        reason: 'failed',
        error: 'The provider declined to answer this request.',
        failure: 'refused',
      },
    ],
  }),
  'a refused key, never echoed': scenario({
    replies: [
      {
        status: 401,
        error: { type: 'error', error: { type: 'authentication_error', message: `Bad ${KEY}` } },
      },
    ],
    expected: [
      expect.objectContaining({ type: 'usage', inputTokens: 0, outputTokens: 0 }),
      {
        type: 'done',
        reason: 'failed',
        error: expect.stringContaining('Bad [redacted]'),
        failure: 'credential',
      },
    ],
  }),
  'a rate limit, with when it lifts': scenario({
    replies: [
      {
        status: 429,
        headers: { 'retry-after': RESETS_AT.toUTCString() },
        error: { type: 'error', error: { type: 'rate_limit_error', message: 'slow down' } },
      },
    ],
    expected: [
      expect.objectContaining({ type: 'usage', inputTokens: 0, outputTokens: 0 }),
      {
        type: 'done',
        reason: 'failed',
        error: expect.stringContaining('slow down'),
        failure: 'rate_limit',
        rateLimit: { resetAt: RESETS_AT.toISOString() },
      },
    ],
  }),
};

let server: Server;
let baseUrl = '';
let replies: Reply[] = [];
let engine: BotEngine;

/** The replies as a provider sends them: over HTTP, as server events. */
function serve(): Server {
  return createServer((request, response) => {
    request.resume().on('end', () => {
      const reply = replies.shift();
      if (!reply) throw new Error('The scenario has no reply left for this request.');
      response.writeHead(reply.status ?? 200, headersOf(reply));
      for (const event of reply.events ?? []) {
        response.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
      }
      if (!reply.hold) response.end(reply.error ? JSON.stringify(reply.error) : undefined);
    });
  });
}

/** Every scenario, played by the SDK in a Node process of its own. */
async function playStandalone(): Promise<StandaloneRun> {
  const host = join(__dirname, '../../__tests__/standalone-bot-turn.spec-support.ts');
  const child = spawn(
    process.execPath,
    ['--experimental-strip-types', '--disable-warning=ExperimentalWarning', host],
    { stdio: ['pipe', 'pipe', 'inherit'] },
  );
  child.stdin.end(JSON.stringify(SCENARIOS));
  return (await json(child.stdout)) as StandaloneRun;
}

/** A turn on the API's engine, its events as JSON carries them. */
async function playInApi({ turn, account, ...host }: Played): Promise<unknown[]> {
  replies = [...host.replies];
  const steers = [...(host.steers ?? [])];
  const stop = new AbortController();
  const events: BotEngineEvent[] = [];
  const run = engine.run({
    ...turn,
    ...account,
    baseUrl,
    engine: 'own',
    tools: host.tools.map(({ result, throws, ...tool }) => ({
      ...tool,
      run: async () => {
        if (!result) throw new Error(throws);
        return result;
      },
    })),
    steering: { take: async () => steers.shift() ?? [] },
    signal: stop.signal,
  });
  for await (const event of run) {
    events.push(event);
    if (event.type === host.stopOn) stop.abort();
  }
  return JSON.parse(JSON.stringify(events));
}

beforeAll(async () => {
  server = serve();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const moduleRef = await Test.createTestingModule({
    imports: [MetricsModule.forRoot({ defaultMetrics: false })],
    providers: [
      ...createMetricsProvider(BotEngineMetrics),
      {
        provide: INNER_BOT_ENGINE,
        useFactory: (own: OwnLoopBotEngine) => createBotEngine(undefined, own),
        inject: [OwnLoopBotEngine],
      },
      OwnLoopBotEngine,
      MeteredBotEngine,
    ],
  }).compile();
  engine = moduleRef.get(MeteredBotEngine);
});

afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe('a turn on the own loop', () => {
  it.each(Object.entries(SCENARIOS))('in the API reports %s', async (_, played) => {
    expect(await playInApi(played)).toEqual(played.expected);
  });

  // What breaks this: the SDK reaching for something only the API has, so a
  // host without it reports a turn differently or cannot load it at all.
  it('in a standalone process reports the same events, loading only the SDK', async () => {
    const { turns, loaded } = await playStandalone();
    for (const [name, played] of Object.entries(SCENARIOS)) {
      expect(turns[name], name).toEqual(played.expected);
    }
    const packages = new Set(
      loaded.map((file) => /packages\/(backend\/)?[^/]+/.exec(file)?.[0] ?? file),
    );
    expect([...packages].sort()).toEqual(['packages/agents-sdk', 'packages/backend/agents']);
  });
});
