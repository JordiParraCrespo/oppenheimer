/**
 * The contract a portable SDK has to keep, characterized through the
 * package's public entry (`index.ts`) only: a real wire adapter over an
 * in-memory `Transport` (the port a host's WebSocket or relay slots into),
 * the turn over in-memory tools, and the exact order of what comes out.
 * Nothing here opens a socket; the adapters' HTTP and SSE parsing are
 * `models/__tests__/` against `RecordedServer`, the decision table is
 * `turn/__tests__/turn.spec.ts`.
 */
import { describe, expect, it, onTestFinished } from 'vitest';
import {
  AnthropicMessagesProvider,
  createModelProvider,
  MODEL_PROVIDER_IDS,
  ModelError,
  type ModelEvent,
  type ModelProvider,
  type ModelRequest,
  RetryFailoverPolicy,
  runTurn,
  type ServerEvent,
  type ToolCallPart,
  type Transport,
  type TransportRequest,
  type TransportResponse,
  type TurnEvent,
  type TurnInput,
  type TurnPorts,
  type TurnToolResult,
} from '../index.js';

const KEY = 'sk-portable-contract-key';

type Wire = Record<string, unknown>;

/** What the in-memory provider answers one request with. */
type Reply =
  | { status?: 200; events: Wire[]; ending?: 'end' | 'break' | 'hang' }
  | { status: number; body: Wire; headers?: Record<string, string> }
  | { refuse: Error };

/**
 * A `Transport` held in memory: each `send` takes the next reply, in order,
 * and one more than scripted throws, which the turn reads as a `network`
 * failure the test's assertions on `sent`, the end and the events then see.
 */
class MemoryTransport implements Transport {
  readonly kind = 'http' as const;
  readonly sent: TransportRequest[] = [];

  constructor(private readonly replies: Reply[]) {}

  async send(request: TransportRequest, signal: AbortSignal): Promise<TransportResponse> {
    this.sent.push(structuredClone(request));
    const reply = this.replies.shift();
    if (!reply) throw new Error(`Unexpected request ${this.sent.length} to ${request.url}`);
    if ('refuse' in reply) throw reply.refuse;
    if ('body' in reply) return jsonResponse(reply.status, reply.body, reply.headers ?? {});
    return streamResponse(reply.events, reply.ending ?? 'end', signal);
  }
}

function jsonResponse(
  status: number,
  body: Wire,
  headers: Record<string, string>,
): TransportResponse {
  const all: Record<string, string> = { 'content-type': 'application/json', ...headers };
  return {
    status,
    header: (name) => all[name.toLowerCase()] ?? null,
    events: () => {
      throw new Error('An error answer is read as text, never as events');
    },
    text: async () => JSON.stringify(body),
  };
}

function streamResponse(
  events: Wire[],
  ending: 'end' | 'break' | 'hang',
  signal: AbortSignal,
): TransportResponse {
  return {
    status: 200,
    header: (name) => (name.toLowerCase() === 'content-type' ? 'text/event-stream' : null),
    async *events(): AsyncGenerator<ServerEvent> {
      for (const event of events) {
        yield { event: String(event.type), data: JSON.stringify(event) };
      }
      if (ending === 'break') throw new Error('socket hang up');
      if (ending === 'hang') {
        // A provider gone quiet: the body rejects once the signal fires, as a fetch body does.
        if (!signal.aborted) {
          await new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true }));
        }
        throw new Error('aborted');
      }
    },
    text: async () => {
      throw new Error('A stream is read as events, never as text');
    },
  };
}

/** One Anthropic Messages answer as its wire events: optional text, then tool calls. */
function answer(options: {
  text?: string;
  thinking?: string;
  calls?: { id: string; name: string; input: unknown }[];
  stop?: string;
  input?: number;
  output?: number;
}): Wire[] {
  const events: Wire[] = [
    { type: 'message_start', message: { usage: { input_tokens: options.input ?? 30 } } },
  ];
  let index = 0;
  if (options.thinking) {
    events.push(
      { type: 'content_block_start', index, content_block: { type: 'thinking' } },
      {
        type: 'content_block_delta',
        index,
        delta: { type: 'thinking_delta', thinking: options.thinking },
      },
      { type: 'content_block_stop', index },
    );
    index += 1;
  }
  if (options.text) {
    events.push(
      { type: 'content_block_start', index, content_block: { type: 'text', text: '' } },
      { type: 'content_block_delta', index, delta: { type: 'text_delta', text: options.text } },
      { type: 'content_block_stop', index },
    );
    index += 1;
  }
  for (const call of options.calls ?? []) {
    events.push(
      {
        type: 'content_block_start',
        index,
        content_block: { type: 'tool_use', id: call.id, name: call.name, input: {} },
      },
      {
        type: 'content_block_delta',
        index,
        delta: { type: 'input_json_delta', partial_json: JSON.stringify(call.input) },
      },
      { type: 'content_block_stop', index },
    );
    index += 1;
  }
  const stop = options.stop ?? ((options.calls?.length ?? 0) > 0 ? 'tool_use' : 'end_turn');
  events.push(
    {
      type: 'message_delta',
      delta: { stop_reason: stop },
      usage: { output_tokens: options.output ?? 7 },
    },
    { type: 'message_stop' },
  );
  return events;
}

function provider(
  transport: Transport,
  effort: readonly ('low' | 'medium' | 'high' | 'xhigh' | 'max')[] = [],
): AnthropicMessagesProvider {
  return new AnthropicMessagesProvider(
    {
      id: 'memory',
      apiKey: KEY,
      baseUrl: 'https://model.invalid',
      auth: 'x-api-key',
      images: true,
      effort,
      defaultMaxOutputTokens: 1024,
    },
    transport,
  );
}

/**
 * In-memory tools: each name answers with a function. A call the turn hands
 * to `run` for a name with none fails the test when it ends (the turn turns a
 * throw from `run` into an error result, so throwing would hide it). A call
 * to a name not listed never reaches `run`: the turn answers it itself.
 */
function tools(
  handlers: Record<string, (call: ToolCallPart, signal: AbortSignal) => Promise<TurnToolResult>>,
  readOnly: readonly string[] = [],
): TurnPorts['tools'] & { calls: string[] } {
  const calls: string[] = [];
  const unexpected: string[] = [];
  onTestFinished(() => expect(unexpected).toEqual([]));
  return {
    calls,
    list: Object.keys(handlers).map((name) => ({
      spec: { name, description: name, inputSchema: { type: 'object' } },
      readOnly: readOnly.includes(name),
    })),
    run: async (call, signal) => {
      calls.push(call.id);
      const handler = handlers[call.name];
      if (!handler) {
        unexpected.push(call.name);
        return { content: [], isError: true };
      }
      return handler(call, signal);
    },
  };
}

const said = (text: string): TurnToolResult => ({
  content: [{ type: 'text', text }],
  isError: false,
});

const INPUT: TurnInput = {
  model: 'test-model',
  system: 'You are a bot.',
  messages: [{ role: 'user', content: [{ type: 'text', text: 'Weather in Paris?' }] }],
};

async function collect(stream: AsyncIterable<TurnEvent>): Promise<TurnEvent[]> {
  const events: TurnEvent[] = [];
  for await (const event of stream) events.push(event);
  expect(events.filter((event) => event.type === 'end')).toHaveLength(1);
  expect(events.at(-1)?.type).toBe('end');
  return events;
}

function endOf(events: TurnEvent[]): Extract<TurnEvent, { type: 'end' }> {
  const last = events.at(-1);
  if (last?.type !== 'end') throw new Error(`the turn did not end last: ${JSON.stringify(last)}`);
  return last;
}

describe('a turn through the public entry, over an in-memory transport', () => {
  it('orders a tool call and its result as: deltas, usage, text.done, tool.started, tool.finished, continue', async () => {
    const transport = new MemoryTransport([
      {
        events: answer({
          text: 'Checking.',
          calls: [{ id: 'c1', name: 'weather', input: { city: 'Paris' } }],
        }),
      },
      { events: answer({ text: '18°C.', input: 50, output: 3 }) },
    ]);
    const model = provider(transport);
    const events = await collect(
      runTurn(
        INPUT,
        { model, tools: tools({ weather: async () => said('18°C') }) },
        new AbortController().signal,
      ),
    );
    const call: ToolCallPart = {
      type: 'tool_call',
      id: 'c1',
      name: 'weather',
      input: { city: 'Paris' },
    };
    const step1 = { inputTokens: 30, outputTokens: 7, cacheReadTokens: 0, cacheWriteTokens: 0 };
    const step2 = { inputTokens: 50, outputTokens: 3, cacheReadTokens: 0, cacheWriteTokens: 0 };
    const total = { inputTokens: 80, outputTokens: 10, cacheReadTokens: 0, cacheWriteTokens: 0 };
    expect(events).toEqual([
      { type: 'text.delta', text: 'Checking.' },
      // tool_call.start and tool_call.delta are `writing`; tool_call.end is not surfaced.
      { type: 'writing' },
      { type: 'writing' },
      { type: 'usage', step: step1, total: step1 },
      // `text.done` comes after the step's `usage`, once the call has ended.
      { type: 'text.done', text: 'Checking.' },
      { type: 'tool.started', call },
      { type: 'tool.finished', call, result: said('18°C') },
      { type: 'continue', reason: 'tool_results', step: 1 },
      { type: 'text.delta', text: '18°C.' },
      { type: 'usage', step: step2, total },
      { type: 'text.done', text: '18°C.' },
      {
        type: 'end',
        reason: 'answered',
        usage: total,
        messages: [
          { role: 'assistant', content: [{ type: 'text', text: 'Checking.' }, call] },
          {
            role: 'tool',
            callId: 'c1',
            name: 'weather',
            content: [{ type: 'text', text: '18°C' }],
          },
          { role: 'assistant', content: [{ type: 'text', text: '18°C.' }] },
        ],
      },
    ]);
    // The second request carries the call and its result in the wire's own shape.
    const second = transport.sent[1]?.body as { messages: { role: string; content: Wire[] }[] };
    expect(second.messages.at(-1)?.content).toEqual([
      {
        type: 'tool_result',
        tool_use_id: 'c1',
        content: [{ type: 'text', text: '18°C' }],
        cache_control: { type: 'ephemeral' },
      },
    ]);
  });

  // What breaks this: a host drawing a call's result before every call of
  // its batch has started, or reading the person's message before the
  // results it was sent after.
  it('starts every call of a read-only batch before finishing any, then steers once, then continues', async () => {
    const transport = new MemoryTransport([
      {
        events: answer({
          calls: [
            { id: 'a', name: 'read', input: {} },
            { id: 'b', name: 'read', input: {} },
            { id: 'c', name: 'write', input: {} },
          ],
        }),
      },
      { events: answer({ text: 'Rome then.' }) },
    ]);
    const steers = [[{ id: 'm1', text: 'Rome, not Paris.' }]];
    const events = await collect(
      runTurn(
        INPUT,
        {
          model: provider(transport),
          tools: tools({ read: async () => said('r'), write: async () => said('w') }, ['read']),
          steering: { take: async () => steers.shift() ?? [] },
        },
        new AbortController().signal,
      ),
    );
    expect(
      events.flatMap((event) => {
        if (event.type === 'tool.started') return [`started ${event.call.id}`];
        if (event.type === 'tool.finished') return [`finished ${event.call.id}`];
        if (event.type === 'steered') return [`steered after ${event.afterCallId}`];
        if (event.type === 'continue') return [`continue ${event.reason}`];
        return [];
      }),
    ).toEqual([
      'started a',
      'started b',
      'finished a',
      'finished b',
      'started c',
      'finished c',
      'steered after c',
      'continue steered',
    ]);
  });

  it('sends the highest effort the provider takes at or below the one asked', async () => {
    const transport = new MemoryTransport([{ events: answer({ text: 'ok' }) }]);
    await collect(
      runTurn(
        { ...INPUT, effort: 'xhigh' },
        { model: provider(transport, ['low', 'medium', 'high']), tools: tools({}) },
        new AbortController().signal,
      ),
    );
    expect(transport.sent[0]?.body).toMatchObject({ output_config: { effort: 'high' } });
  });

  it('counts cached input inside inputTokens, and reports the cache’s share apart', async () => {
    const transport = new MemoryTransport([
      {
        events: [
          {
            type: 'message_start',
            message: {
              usage: {
                input_tokens: 10,
                cache_read_input_tokens: 90,
                cache_creation_input_tokens: 5,
              },
            },
          },
          ...answer({ text: 'ok', input: 0 }).slice(1),
        ],
      },
    ]);
    const end = endOf(
      await collect(
        runTurn(
          INPUT,
          { model: provider(transport), tools: tools({}) },
          new AbortController().signal,
        ),
      ),
    );
    expect(end.usage).toEqual({
      inputTokens: 105,
      outputTokens: 7,
      cacheReadTokens: 90,
      cacheWriteTokens: 5,
    });
  });

  it('streams thinking as thinking.delta and never as text.done', async () => {
    const transport = new MemoryTransport([
      { events: answer({ thinking: 'Paris is in France.', text: 'Sunny.' }) },
    ]);
    const events = await collect(
      runTurn(
        INPUT,
        { model: provider(transport), tools: tools({}) },
        new AbortController().signal,
      ),
    );
    expect(events.map((event) => event.type)).toEqual([
      'thinking.delta',
      'text.delta',
      'usage',
      'text.done',
      'end',
    ]);
    expect(endOf(events).messages).toEqual([
      {
        role: 'assistant',
        content: [
          { type: 'thinking', text: 'Paris is in France.' },
          { type: 'text', text: 'Sunny.' },
        ],
      },
    ]);
  });

  // What breaks this: a blank line before a call reaching the person as a
  // message of its own.
  it('sends no text.done for a text part that is only whitespace', async () => {
    const transport = new MemoryTransport([
      {
        events: answer({
          text: '  \n ',
          calls: [{ id: 'c1', name: 'weather', input: { city: 'Paris' } }],
        }),
      },
      { events: answer({ text: '18°C.' }) },
    ]);
    const events = await collect(
      runTurn(
        INPUT,
        { model: provider(transport), tools: tools({ weather: async () => said('18°C') }) },
        new AbortController().signal,
      ),
    );
    expect(events.filter((event) => event.type === 'text.done')).toEqual([
      { type: 'text.done', text: '18°C.' },
    ]);
  });

  it('ends a refusal as refused with no error, keeping its words and dropping its calls', async () => {
    const transport = new MemoryTransport([
      {
        events: answer({
          text: 'I can’t help with that.',
          calls: [{ id: 'c1', name: 'weather', input: {} }],
          stop: 'refusal',
        }),
      },
    ]);
    const box = tools({ weather: async () => said('never') });
    const events = await collect(
      runTurn(INPUT, { model: provider(transport), tools: box }, new AbortController().signal),
    );
    const end = endOf(events);
    expect(end.reason).toBe('refused');
    expect(end.error).toBeUndefined();
    expect(end.messages).toEqual([
      { role: 'assistant', content: [{ type: 'text', text: 'I can’t help with that.' }] },
    ]);
    expect(box.calls).toEqual([]);
    expect(events.some((event) => event.type === 'tool.started')).toBe(false);
  });

  it('carries a provider refusal of the key to the end as a ModelError, the key kept out', async () => {
    const transport = new MemoryTransport([
      {
        status: 401,
        body: { type: 'error', error: { type: 'authentication_error', message: `bad key ${KEY}` } },
      },
    ]);
    const end = endOf(
      await collect(
        runTurn(
          INPUT,
          {
            model: provider(transport),
            tools: tools({}),
            failover: new RetryFailoverPolicy({ baseDelayMs: 0 }),
          },
          new AbortController().signal,
        ),
      ),
    );
    expect(end.reason).toBe('failed');
    expect(end.error).toBeInstanceOf(ModelError);
    expect(end.error).toMatchObject({ kind: 'auth', status: 401, retryable: false });
    expect(end.error?.message).not.toContain(KEY);
    expect(transport.sent).toHaveLength(1);
  });

  it('reads a transport that never answered as a network error, retried while nothing was shown', async () => {
    const transport = new MemoryTransport([
      { refuse: new Error('ECONNRESET') },
      { events: answer({ text: 'Back.' }) },
    ]);
    const events = await collect(
      runTurn(
        INPUT,
        {
          model: provider(transport),
          tools: tools({}),
          failover: new RetryFailoverPolicy({ baseDelayMs: 0, random: () => 0 }),
        },
        new AbortController().signal,
      ),
    );
    const retrying = events.find((event) => event.type === 'retrying');
    expect(retrying).toMatchObject({ type: 'retrying', attempt: 1, afterMs: 0 });
    expect(retrying?.type === 'retrying' && retrying.error.kind).toBe('network');
    expect(endOf(events).reason).toBe('answered');
  });

  // What breaks this: an answer whose calls came with end_turn ending the
  // turn with its calls unanswered.
  it('runs the calls of an answer that stopped as end_turn, and goes on', async () => {
    const transport = new MemoryTransport([
      {
        events: answer({
          calls: [{ id: 'c1', name: 'weather', input: { city: 'Paris' } }],
          stop: 'end_turn',
        }),
      },
      { events: answer({ text: '18°C.' }) },
    ]);
    const weather = tools({ weather: async () => said('18°C') });
    const events = await collect(
      runTurn(INPUT, { model: provider(transport), tools: weather }, new AbortController().signal),
    );
    expect(weather.calls).toEqual(['c1']);
    expect(events).toContainEqual({ type: 'continue', reason: 'tool_results', step: 1 });
    expect(endOf(events).reason).toBe('answered');
    expect(transport.sent).toHaveLength(2);
  });

  // What breaks this: a host that sums the `usage` events for billing would
  // miss the tokens of a failed attempt the turn retried; `end.usage` has them.
  it('counts a retried attempt’s tokens in the turn’s total without a usage event of its own', async () => {
    const transport = new MemoryTransport([
      {
        events: [
          { type: 'message_start', message: { usage: { input_tokens: 40 } } },
          { type: 'error', error: { type: 'overloaded_error', message: 'busy' } },
        ],
      },
      { events: answer({ text: 'Done.', input: 40, output: 2 }) },
    ]);
    const events = await collect(
      runTurn(
        INPUT,
        {
          model: provider(transport),
          tools: tools({}),
          failover: new RetryFailoverPolicy({ baseDelayMs: 0, random: () => 0 }),
        },
        new AbortController().signal,
      ),
    );
    const steps = events.flatMap((event) => (event.type === 'usage' ? [event.step] : []));
    expect(steps).toEqual([
      { inputTokens: 40, outputTokens: 2, cacheReadTokens: 0, cacheWriteTokens: 0 },
    ]);
    const total = { inputTokens: 80, outputTokens: 2, cacheReadTokens: 0, cacheWriteTokens: 0 };
    expect(endOf(events).usage).toEqual(total);
    const last = events.filter((event) => event.type === 'usage').at(-1);
    expect(last?.type === 'usage' && last.total).toEqual(total);
  });

  it('does not retry a stream that broke after its words were shown, and fails with network', async () => {
    const transport = new MemoryTransport([
      {
        events: [
          { type: 'message_start', message: { usage: { input_tokens: 10 } } },
          { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
          { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Half' } },
        ],
        ending: 'break',
      },
    ]);
    const end = endOf(
      await collect(
        runTurn(
          INPUT,
          {
            model: provider(transport),
            tools: tools({}),
            failover: new RetryFailoverPolicy({ baseDelayMs: 0 }),
          },
          new AbortController().signal,
        ),
      ),
    );
    expect(end).toMatchObject({ reason: 'failed', error: { kind: 'network' } });
    expect(end.messages).toEqual([
      { role: 'assistant', content: [{ type: 'text', text: 'Half' }] },
    ]);
    expect(transport.sent).toHaveLength(1);
  });

  it('ends stopped on cancel mid-stream, keeping the partial words and sending nothing more', async () => {
    const transport = new MemoryTransport([
      {
        events: [
          { type: 'message_start', message: { usage: { input_tokens: 10 } } },
          { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
          { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Half' } },
        ],
        ending: 'hang',
      },
    ]);
    const controller = new AbortController();
    const events: TurnEvent[] = [];
    for await (const event of runTurn(
      INPUT,
      { model: provider(transport), tools: tools({}) },
      controller.signal,
    )) {
      events.push(event);
      if (event.type === 'text.delta') controller.abort();
    }
    expect(events.map((event) => event.type)).toEqual(['text.delta', 'usage', 'text.done', 'end']);
    expect(endOf(events)).toMatchObject({
      reason: 'stopped',
      messages: [{ role: 'assistant', content: [{ type: 'text', text: 'Half' }] }],
    });
    expect(endOf(events).error).toBeUndefined();
    expect(transport.sent).toHaveLength(1);
  });

  it('ends stopped on cancel during a tool, answering every call once and asking the model no more', async () => {
    const transport = new MemoryTransport([
      {
        events: answer({
          calls: [
            { id: 'a', name: 'write', input: {} },
            { id: 'b', name: 'write', input: {} },
          ],
        }),
      },
    ]);
    const controller = new AbortController();
    const seen: boolean[] = [];
    const box = tools({
      write: async (_call, signal) => {
        controller.abort();
        seen.push(signal.aborted);
        return said('written');
      },
    });
    const events = await collect(
      runTurn(INPUT, { model: provider(transport), tools: box }, controller.signal),
    );
    expect(
      events
        .filter((event) => event.type.startsWith('tool.') || event.type === 'end')
        .map((event) =>
          event.type === 'tool.finished'
            ? `finished ${event.call.id} ${event.result.isError ? 'error' : 'ok'}`
            : event.type === 'tool.started'
              ? `started ${event.call.id}`
              : `end ${(event as { reason: string }).reason}`,
        ),
    ).toEqual(['started a', 'finished a ok', 'finished b error', 'end stopped']);
    expect(box.calls).toEqual(['a']);
    // The tool's own signal is the turn's: it sees the Stop it caused.
    expect(seen).toEqual([true]);
    expect(transport.sent).toHaveLength(1);
  });

  // What breaks this: a host reading `end.error` for the cause of every
  // failed turn, when a throwing model port leaves none.
  it('ends failed with no error when the model port throws, keeping what the turn had before', async () => {
    const transport = new MemoryTransport([
      { events: answer({ calls: [{ id: 'c1', name: 'weather', input: {} }] }) },
    ]);
    const real = provider(transport);
    let streams = 0;
    const breaking: ModelProvider = {
      id: 'breaking',
      wire: 'anthropic-messages',
      capabilities: () => {
        throw new Error('Unexpected capabilities call');
      },
      stream(request: ModelRequest, signal: AbortSignal): AsyncIterable<ModelEvent> {
        streams += 1;
        if (streams === 1) return real.stream(request, signal);
        return {
          [Symbol.asyncIterator]: () => ({
            next: () => Promise.reject(new Error('port broke')),
          }),
        };
      },
    };
    const events = await collect(
      runTurn(
        INPUT,
        { model: breaking, tools: tools({ weather: async () => said('18°C') }) },
        new AbortController().signal,
      ),
    );
    const call: ToolCallPart = { type: 'tool_call', id: 'c1', name: 'weather', input: {} };
    expect(events.at(-1)).toEqual({
      type: 'end',
      reason: 'failed',
      messages: [
        { role: 'assistant', content: [call] },
        { role: 'tool', callId: 'c1', name: 'weather', content: [{ type: 'text', text: '18°C' }] },
      ],
      usage: { inputTokens: 30, outputTokens: 7, cacheReadTokens: 0, cacheWriteTokens: 0 },
    });
    expect(streams).toBe(2);
  });

  it('answers a throwing tool port with an error result carrying its message, and goes on', async () => {
    const transport = new MemoryTransport([
      { events: answer({ calls: [{ id: 'c1', name: 'weather', input: {} }] }) },
      { events: answer({ text: 'It failed.' }) },
    ]);
    const box = tools({
      weather: async () => {
        throw new Error('forecast service down');
      },
    });
    const steering = {
      take: async (): Promise<never> => {
        throw new Error('queue down');
      },
    };
    const events = await collect(
      runTurn(
        INPUT,
        { model: provider(transport), tools: box, steering },
        new AbortController().signal,
      ),
    );
    expect(events.find((event) => event.type === 'tool.finished')).toMatchObject({
      result: { content: [{ type: 'text', text: 'forecast service down' }], isError: true },
    });
    // A throwing steering port delivers nothing and the turn goes on.
    expect(events.some((event) => event.type === 'steered')).toBe(false);
    expect(endOf(events).reason).toBe('answered');
  });
});

describe('what every provider says it supports', () => {
  const capabilitiesOf = (id: (typeof MODEL_PROVIDER_IDS)[number]) =>
    createModelProvider({
      provider: id,
      apiKey: KEY,
      ...(id === 'chatgpt' ? { accountId: 'acct' } : {}),
    }).capabilities('test-model');

  // What breaks this: a host offering a WebSocket transport, or relying on a
  // context window the adapter reports, before any adapter supports either.
  it.each(MODEL_PROVIDER_IDS)(
    '%s takes HTTP only and leaves the context window to the caller',
    (id) => {
      const capabilities = capabilitiesOf(id);
      expect(capabilities.transports).toEqual(['http']);
      expect(capabilities.contextWindow).toBeNull();
    },
  );

  it('reports which providers read images, how each caches prompts and the effort each takes', () => {
    const table = Object.fromEntries(
      MODEL_PROVIDER_IDS.map((id) => {
        const { images, promptCache, effort } = capabilitiesOf(id);
        return [id, { images, promptCache, effort }];
      }),
    );
    const all = ['low', 'medium', 'high', 'xhigh', 'max'];
    expect(table).toEqual({
      anthropic: { images: true, promptCache: 'explicit', effort: all },
      glm: { images: false, promptCache: 'explicit', effort: ['low', 'medium', 'high'] },
      deepseek: { images: false, promptCache: 'explicit', effort: ['low', 'high', 'max'] },
      openai: { images: true, promptCache: 'automatic', effort: all },
      chatgpt: { images: true, promptCache: 'automatic', effort: all },
      xai: { images: true, promptCache: 'automatic', effort: ['low', 'medium', 'high', 'xhigh'] },
      gemini: {
        images: true,
        promptCache: 'automatic',
        effort: ['low', 'medium', 'high', 'xhigh'],
      },
    });
  });
});
