/**
 * The turn over a scripted model and fake tools: the decision for every
 * step and end, tool results always one per call (run, refused, failed or
 * interrupted), read-only calls side by side, Stop at any point, and what
 * the person sends meanwhile becoming a message of the turn. The model
 * ports themselves are `models/__tests__/`.
 */
import { describe, expect, it } from 'vitest';
import { ModelError } from '../../models/model.errors.js';
import type {
  AssistantMessage,
  ModelCapabilities,
  ModelEvent,
  ModelProvider,
  ModelRequest,
  StopReason,
  ToolCallPart,
  Usage,
} from '../../models/model.types.js';
import { RetryFailoverPolicy } from '../failover.js';
import { decide, runTurn, type TurnState } from '../turn.js';
import type { TurnEvent, TurnInput, TurnPorts, TurnTool, TurnToolResult } from '../turn.types.js';

const USAGE: Usage = { inputTokens: 10, outputTokens: 5, cacheReadTokens: 2, cacheWriteTokens: 0 };

/** One answer the fake model gives, in order. */
interface Answer {
  text?: string;
  calls?: Omit<ToolCallPart, 'type'>[];
  reason?: StopReason;
  error?: ModelError;
  /** Waits for the signal before answering: a model still writing when Stop comes. */
  hang?: boolean;
}

class ScriptedModel implements ModelProvider {
  readonly id = 'fake';
  readonly wire = 'anthropic-messages' as const;
  readonly requests: ModelRequest[] = [];
  constructor(private readonly answers: Answer[]) {}

  capabilities(): ModelCapabilities {
    return {
      images: false,
      effort: [],
      promptCache: 'none',
      contextWindow: null,
      transports: ['http'],
    };
  }

  async *stream(request: ModelRequest, signal: AbortSignal): AsyncIterable<ModelEvent> {
    this.requests.push(structuredClone(request));
    const answer = this.answers.shift() ?? { text: 'out of script' };
    const content: AssistantMessage['content'] = [];
    if (answer.text) {
      yield { type: 'text.delta', text: answer.text };
      content.push({ type: 'text', text: answer.text });
    }
    if (answer.hang) {
      if (!signal.aborted) {
        await new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true }));
      }
      yield {
        type: 'done',
        reason: 'aborted',
        message: { role: 'assistant', content },
        usage: USAGE,
      };
      return;
    }
    for (const call of answer.calls ?? []) content.push({ type: 'tool_call', ...call });
    const reason = answer.reason ?? ((answer.calls?.length ?? 0) > 0 ? 'tool_use' : 'end_turn');
    yield {
      type: 'done',
      reason,
      message: { role: 'assistant', content },
      usage: USAGE,
      ...(answer.error ? { error: answer.error } : {}),
    };
  }
}

const tool = (name: string, readOnly = false): TurnTool => ({
  spec: { name, description: name, inputSchema: { type: 'object' } },
  readOnly,
});

const text = (value: string): TurnToolResult => ({
  content: [{ type: 'text', text: value }],
  isError: false,
});

function ports(
  model: ScriptedModel,
  run: (call: ToolCallPart, signal: AbortSignal) => Promise<TurnToolResult> = async (call) =>
    text(`${call.name} ok`),
  extra: Partial<TurnPorts> = {},
  tools: TurnTool[] = [tool('read_a', true), tool('read_b', true), tool('write_c')],
): TurnPorts {
  return { model, tools: { list: tools, run }, ...extra };
}

const INPUT: TurnInput = {
  model: 'test-model',
  system: 'You are a bot.',
  messages: [{ role: 'user', content: [{ type: 'text', text: 'Hello' }] }],
};

async function collect(stream: AsyncIterable<TurnEvent>) {
  const events: TurnEvent[] = [];
  for await (const event of stream) events.push(event);
  const ends = events.filter((event) => event.type === 'end');
  expect(ends).toHaveLength(1);
  expect(events.at(-1)?.type).toBe('end');
  return { events, end: ends[0] as Extract<TurnEvent, { type: 'end' }> };
}

const call = (id: string, name: string, input: unknown = {}) => ({ id, name, input });

describe('decide', () => {
  const state: TurnState = { step: 1, added: [], usage: USAGE };
  const message = (calls: number): AssistantMessage => ({
    role: 'assistant',
    content: Array.from({ length: calls }, (_, index) => ({
      type: 'tool_call' as const,
      id: `c${index}`,
      name: 'read_a',
      input: {},
    })),
  });

  it.each([
    ['end_turn', 0, { do: 'end', reason: 'answered' }],
    ['tool_use', 2, { do: 'run_tools' }],
    ['tool_use', 0, { do: 'end', reason: 'answered' }],
    ['max_tokens', 0, { do: 'end', reason: 'max_tokens' }],
    ['refused', 0, { do: 'end', reason: 'refused' }],
    ['aborted', 1, { do: 'end', reason: 'stopped' }],
  ] as const)('after a model call that ended %s with %i calls: %o', (reason, calls, next) => {
    expect(decide(state, { after: 'model', reason, message: message(calls) })).toMatchObject(next);
  });

  it('ends a failed model call as failed, carrying its error', () => {
    const error = new ModelError('overloaded', 'fake', 'busy');
    expect(decide(state, { after: 'model', reason: 'error', message: message(0), error })).toEqual({
      do: 'end',
      reason: 'failed',
      error,
    });
  });

  it.each([
    [{ steered: false, stopped: false }, undefined, { do: 'call_model', reason: 'tool_results' }],
    [{ steered: true, stopped: false }, undefined, { do: 'call_model', reason: 'steered' }],
    [{ steered: false, stopped: true }, undefined, { do: 'end', reason: 'stopped' }],
    [{ steered: false, stopped: false }, 1, { do: 'end', reason: 'max_steps' }],
    [{ steered: false, stopped: false }, 2, { do: 'call_model', reason: 'tool_results' }],
  ] as const)('after tools %o with max steps %s: %o', (outcome, maxSteps, next) => {
    expect(decide(state, { after: 'tools', ...outcome }, maxSteps)).toEqual(next);
  });
});

describe('runTurn', () => {
  it('ends answered with the answer as the one message it added', async () => {
    const model = new ScriptedModel([{ text: 'Hi there.' }]);
    const { events, end } = await collect(
      runTurn(INPUT, ports(model), new AbortController().signal),
    );
    expect(events.map((event) => event.type)).toEqual(['text.delta', 'usage', 'text.done', 'end']);
    expect(end).toMatchObject({ reason: 'answered', usage: USAGE });
    expect(end.messages).toEqual([
      { role: 'assistant', content: [{ type: 'text', text: 'Hi there.' }] },
    ]);
  });

  it('runs the called tool, hands its result to the next call, then ends with the answer', async () => {
    const model = new ScriptedModel([
      { calls: [call('c1', 'write_c', { x: 1 })] },
      { text: 'Done.' },
    ]);
    const ran: unknown[] = [];
    const { events, end } = await collect(
      runTurn(
        INPUT,
        ports(model, async (c) => {
          ran.push(c.input);
          return text('written');
        }),
        new AbortController().signal,
      ),
    );
    expect(ran).toEqual([{ x: 1 }]);
    expect(events.find((event) => event.type === 'continue')).toEqual({
      type: 'continue',
      reason: 'tool_results',
      step: 1,
    });
    expect(model.requests[1]?.messages.at(-1)).toEqual({
      role: 'tool',
      callId: 'c1',
      name: 'write_c',
      content: [{ type: 'text', text: 'written' }],
    });
    expect(end.reason).toBe('answered');
    expect(end.messages.map((message) => message.role)).toEqual(['assistant', 'tool', 'assistant']);
    expect(end.usage.inputTokens).toBe(20);
  });

  it('runs read-only calls side by side and a writing call alone, results in call order', async () => {
    const model = new ScriptedModel([
      {
        calls: [
          call('a', 'read_a'),
          call('b', 'read_b'),
          call('c', 'write_c'),
          call('d', 'read_a'),
        ],
      },
      { text: 'ok' },
    ]);
    const running = new Set<string>();
    const together: string[][] = [];
    const release: (() => void)[] = [];
    const run = (c: ToolCallPart) =>
      new Promise<TurnToolResult>((resolve) => {
        running.add(c.id);
        together.push([...running].sort());
        release.push(() => {
          running.delete(c.id);
          resolve(text(c.id));
        });
        queueMicrotask(() => setTimeout(() => release.shift()?.(), 5));
      });
    const { end } = await collect(runTurn(INPUT, ports(model, run), new AbortController().signal));
    expect(together).toContainEqual(['a', 'b']);
    expect(together.some((ids) => ids.includes('c') && ids.length > 1)).toBe(false);
    expect(
      end.messages.flatMap((message) => (message.role === 'tool' ? [message.callId] : [])),
    ).toEqual(['a', 'b', 'c', 'd']);
  });

  it('answers a call it cannot run with an error that says why, and runs nothing for it', async () => {
    const model = new ScriptedModel([
      {
        calls: [
          call('u', 'no_such_tool'),
          {
            id: 'j',
            name: 'write_c',
            input: {},
            inputError: 'The arguments were not a JSON object.',
          },
          call('t', 'read_a'),
        ],
      },
      { text: 'ok' },
    ]);
    const ran: string[] = [];
    const { end } = await collect(
      runTurn(
        INPUT,
        ports(model, async (c) => {
          ran.push(c.id);
          throw new Error('disk full');
        }),
        new AbortController().signal,
      ),
    );
    expect(ran).toEqual(['t']);
    const results = end.messages.flatMap((message) => (message.role === 'tool' ? [message] : []));
    expect(results.map((result) => [result.callId, result.isError])).toEqual([
      ['u', true],
      ['j', true],
      ['t', true],
    ]);
    expect(JSON.stringify(results[0]?.content)).toContain('There is no tool named no_such_tool');
    expect(JSON.stringify(results[2]?.content)).toContain('disk full');
  });

  it('ends stopped on Stop during the tools, every call still answered once', async () => {
    const model = new ScriptedModel([{ calls: [call('a', 'write_c'), call('b', 'write_c')] }]);
    const controller = new AbortController();
    const { events, end } = await collect(
      runTurn(
        INPUT,
        ports(model, async () => {
          controller.abort();
          return text('first ran');
        }),
        controller.signal,
      ),
    );
    expect(end.reason).toBe('stopped');
    const finished = events.flatMap((event) => (event.type === 'tool.finished' ? [event] : []));
    expect(finished.map((event) => [event.call.id, event.result.isError])).toEqual([
      ['a', false],
      ['b', true],
    ]);
    expect(end.messages.filter((message) => message.role === 'tool')).toHaveLength(2);
    expect(model.requests).toHaveLength(1);
  });

  it('runs no call when Stop comes while its start is being handled', async () => {
    const model = new ScriptedModel([{ calls: [call('a', 'write_c')] }]);
    const controller = new AbortController();
    const ran: string[] = [];
    const turn = runTurn(
      INPUT,
      ports(model, async (c) => {
        ran.push(c.id);
        return text('ran');
      }),
      controller.signal,
    );
    const events: TurnEvent[] = [];
    for await (const event of turn) {
      events.push(event);
      if (event.type === 'tool.started') controller.abort();
    }
    expect(ran).toEqual([]);
    const end = events.at(-1);
    expect(end).toMatchObject({ type: 'end', reason: 'stopped' });
    const finished = events.flatMap((event) => (event.type === 'tool.finished' ? [event] : []));
    expect(finished.map((event) => [event.call.id, event.result.isError])).toEqual([['a', true]]);
  });

  it('ends stopped on Stop while the model writes, keeping what it wrote', async () => {
    const model = new ScriptedModel([{ text: 'Half', hang: true }]);
    const controller = new AbortController();
    const turn = runTurn(INPUT, ports(model), controller.signal);
    const events: TurnEvent[] = [];
    for await (const event of turn) {
      events.push(event);
      if (event.type === 'text.delta') controller.abort();
    }
    const end = events.at(-1);
    expect(end).toMatchObject({ type: 'end', reason: 'stopped' });
    expect(end?.type === 'end' && end.messages).toEqual([
      { role: 'assistant', content: [{ type: 'text', text: 'Half' }] },
    ]);
  });

  it('makes what the person sent meanwhile a message of the turn after the results', async () => {
    const model = new ScriptedModel([
      { calls: [call('a', 'read_a')] },
      { text: 'Changed course.' },
    ]);
    const steers = [[{ id: 'm1', text: 'Actually, use Rome.' }], []];
    const { events, end } = await collect(
      runTurn(
        INPUT,
        ports(model, undefined, { steering: { take: async () => steers.shift() ?? [] } }),
        new AbortController().signal,
      ),
    );
    expect(events).toContainEqual({
      type: 'steered',
      steers: [{ id: 'm1', text: 'Actually, use Rome.' }],
      afterCallId: 'a',
    });
    expect(events).toContainEqual({ type: 'continue', reason: 'steered', step: 1 });
    expect(model.requests[1]?.messages.slice(-2)).toEqual([
      expect.objectContaining({ role: 'tool', callId: 'a' }),
      { role: 'user', content: [{ type: 'text', text: 'Actually, use Rome.' }] },
    ]);
    expect(end.reason).toBe('answered');
  });

  it('delivers nothing when asking for the person’s messages fails, and goes on', async () => {
    const model = new ScriptedModel([{ calls: [call('a', 'read_a')] }, { text: 'ok' }]);
    const { events, end } = await collect(
      runTurn(
        INPUT,
        ports(model, undefined, {
          steering: {
            take: async () => {
              throw new Error('queue down');
            },
          },
        }),
        new AbortController().signal,
      ),
    );
    expect(events.some((event) => event.type === 'steered')).toBe(false);
    expect(end.reason).toBe('answered');
  });

  it('ends at max_steps after the tools of its last allowed call, results kept', async () => {
    const model = new ScriptedModel([{ calls: [call('a', 'read_a')] }]);
    const { end } = await collect(
      runTurn({ ...INPUT, maxSteps: 1 }, ports(model), new AbortController().signal),
    );
    expect(end.reason).toBe('max_steps');
    expect(end.messages.map((message) => message.role)).toEqual(['assistant', 'tool']);
    expect(model.requests).toHaveLength(1);
  });

  // What breaks this: the person's messages taken on the last allowed step,
  // when no model call is left to read them, and lost with the turn.
  it('leaves the person’s messages waiting when no step is left to read them', async () => {
    const model = new ScriptedModel([{ calls: [call('a', 'read_a')] }]);
    let asked = 0;
    const { end } = await collect(
      runTurn(
        { ...INPUT, maxSteps: 1 },
        ports(model, undefined, {
          steering: {
            take: async () => {
              asked += 1;
              return [{ id: 'm1', text: 'Also check Rome.' }];
            },
          },
        }),
        new AbortController().signal,
      ),
    );
    expect(end.reason).toBe('max_steps');
    expect(asked).toBe(0);
  });

  // What breaks this: an answer that ends without running its calls kept
  // with them, so the turn's messages hold a call with no result, which the
  // next request and the session log refuse.
  it.each(['max_tokens', 'error', 'refused'] as const)(
    'keeps no unanswered call in the messages when the answer ends %s',
    async (reason) => {
      const model = new ScriptedModel([
        {
          text: 'Writing the file',
          calls: [call('a', 'write_c')],
          reason,
          ...(reason === 'error' ? { error: new ModelError('network', 'fake', 'reset') } : {}),
        },
      ]);
      const { end } = await collect(runTurn(INPUT, ports(model), new AbortController().signal));
      expect(end.messages).toEqual([
        { role: 'assistant', content: [{ type: 'text', text: 'Writing the file' }] },
      ]);
    },
  );

  // What breaks this: a passing overload failing the turn the SDKs would
  // have retried, or a retry counted as a step.
  it('sends a failed call again when nothing of it was shown, and answers', async () => {
    const busy = new ModelError('overloaded', 'fake', 'busy');
    const model = new ScriptedModel([{ reason: 'error', error: busy }, { text: 'Done.' }]);
    const failover = new RetryFailoverPolicy({ baseDelayMs: 0 });
    const { events, end } = await collect(
      runTurn(
        { ...INPUT, maxSteps: 1 },
        ports(model, undefined, { failover }),
        new AbortController().signal,
      ),
    );
    expect(events).toContainEqual({ type: 'retrying', attempt: 1, afterMs: 0, error: busy });
    expect(model.requests).toHaveLength(2);
    expect(end).toMatchObject({ reason: 'answered' });
    expect(end.messages).toEqual([
      { role: 'assistant', content: [{ type: 'text', text: 'Done.' }] },
    ]);
  });

  // What breaks this: the person reading the same words twice.
  it('does not send a call again once its text was shown', async () => {
    const model = new ScriptedModel([
      { text: 'Half an', reason: 'error', error: new ModelError('network', 'fake', 'reset') },
    ]);
    const failover = new RetryFailoverPolicy({ baseDelayMs: 0 });
    const { end } = await collect(
      runTurn(INPUT, ports(model, undefined, { failover }), new AbortController().signal),
    );
    expect(model.requests).toHaveLength(1);
    expect(end.reason).toBe('failed');
  });

  it('fails with the last error once the policy gives up', async () => {
    const busy = new ModelError('overloaded', 'fake', 'busy');
    const model = new ScriptedModel(
      Array.from({ length: 5 }, () => ({ reason: 'error' as const, error: busy })),
    );
    const failover = new RetryFailoverPolicy({ baseDelayMs: 0 });
    const { end } = await collect(
      runTurn(INPUT, ports(model, undefined, { failover }), new AbortController().signal),
    );
    expect(model.requests).toHaveLength(4);
    expect(end).toMatchObject({ reason: 'failed', error: busy });
  });

  it('ends stopped on Stop during the wait, and asks the model no more', async () => {
    const model = new ScriptedModel([
      { reason: 'error', error: new ModelError('overloaded', 'fake', 'busy') },
      { text: 'never' },
    ]);
    const controller = new AbortController();
    const failover = new RetryFailoverPolicy({ baseDelayMs: 60_000 });
    const events: TurnEvent[] = [];
    for await (const event of runTurn(
      INPUT,
      ports(model, undefined, { failover }),
      controller.signal,
    )) {
      events.push(event);
      if (event.type === 'retrying') controller.abort();
    }
    expect(events.at(-1)).toMatchObject({ type: 'end', reason: 'stopped' });
    expect(model.requests).toHaveLength(1);
  });

  it('ends failed with the model error when the model call fails', async () => {
    const error = new ModelError('rate_limited', 'fake', 'slow down', { resetAt: new Date(0) });
    const model = new ScriptedModel([{ reason: 'error', error }]);
    const { end } = await collect(runTurn(INPUT, ports(model), new AbortController().signal));
    expect(end).toMatchObject({ reason: 'failed', error });
    expect(end.messages).toEqual([]);
  });

  it('sends every tool and the input to each model call', async () => {
    const model = new ScriptedModel([{ text: 'ok' }]);
    await collect(
      runTurn(
        { ...INPUT, effort: 'high', cacheKey: 'chat-1' },
        ports(model),
        new AbortController().signal,
      ),
    );
    expect(model.requests[0]).toMatchObject({
      model: 'test-model',
      system: 'You are a bot.',
      effort: 'high',
      cacheKey: 'chat-1',
    });
    expect(model.requests[0]?.tools.map((spec) => spec.name)).toEqual([
      'read_a',
      'read_b',
      'write_c',
    ]);
  });
});
