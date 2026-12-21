/**
 * The `BotEngine` port and its bridge to `LlmService`, characterized
 * through the package's public entry (`index.ts`) only and in memory: what
 * a host reads from a turn's stream, in what order, and what reaches a
 * caller of `complete` or of `engineLlm` on a refusal, a cancel, a failure
 * and usage. It pins today's behaviour, gaps included, for a portable SDK
 * to keep or to change on purpose. The loop under `OwnBotEngine` is the engine package's
 * `portable-turn.contract.spec.ts`; the SDK engines are their own specs.
 */
import { LlmError, LlmRateLimitError } from '@oppenheimer/backend-llm';
import { describe, expect, it } from 'vitest';
import * as agents from '../index';
import {
  BotCompletionError,
  BotEngine,
  type BotEngineEvent,
  type BotEngineTool,
  type BotTurnRequest,
  engineCapabilities,
  engineLlm,
  FakeBotEngine,
  type FakeScriptEvent,
} from '../index';

const KEY = 'sk-portable-key-123456';
const SCRATCH = '/srv/turns/turn-42';

function request(overrides: Partial<BotTurnRequest> = {}): BotTurnRequest {
  return {
    provider: 'anthropic',
    apiKey: KEY,
    model: 'test-model',
    systemPrompt: 'You are a bot.',
    history: [],
    message: 'Hello',
    tools: [],
    signal: new AbortController().signal,
    scratchDir: SCRATCH,
    ...overrides,
  };
}

async function collect(stream: AsyncIterable<BotEngineEvent>): Promise<BotEngineEvent[]> {
  const events: BotEngineEvent[] = [];
  for await (const event of stream) events.push(event);
  return events;
}

const weather: BotEngineTool = {
  name: 'weather',
  description: 'Weather now.',
  inputSchema: { type: 'object' },
  readOnly: true,
  run: async () => ({ content: `18°C (key ${KEY})`, data: { source: 'memory' } }),
};

describe('a turn’s stream through the port', () => {
  it('passes a tool round through the guard as tool.started, tool.finished, steered, usage and one done last, dropping what follows', async () => {
    const steers = [[{ id: 'm1', text: 'Rome instead.' }]];
    const engine = new FakeBotEngine(() => [
      { type: 'text.done', text: 'Checking.' },
      { type: 'tool.started', callId: 'c1', name: 'weather', input: { city: 'Paris' } },
      { type: 'text.done', text: 'Rome it is.' },
      { type: 'usage', inputTokens: 60, outputTokens: 14 },
      { type: 'done', reason: 'completed' },
      { type: 'text.done', text: 'never seen' },
    ]);
    const events = await collect(
      engine.run(
        request({ tools: [weather], steering: { take: async () => steers.shift() ?? [] } }),
      ),
    );
    expect(events).toEqual([
      { type: 'text.done', text: 'Checking.' },
      { type: 'tool.started', callId: 'c1', name: 'weather', input: { city: 'Paris' } },
      {
        type: 'tool.finished',
        callId: 'c1',
        name: 'weather',
        output: '18°C (key [redacted])',
        isError: false,
        data: { source: 'memory' },
      },
      { type: 'steered', callId: 'c1', steers: [{ id: 'm1', text: 'Rome instead.' }] },
      { type: 'text.done', text: 'Rome it is.' },
      { type: 'usage', inputTokens: 60, outputTokens: 14 },
      { type: 'done', reason: 'completed' },
    ]);
  });

  // What breaks this: a key or the server's path reaching the chat in halves
  // because an engine split it across two deltas.
  it('holds back a delta that may start the key or the scratch path until the next event shows it', async () => {
    const engine = new FakeBotEngine(() => [
      { type: 'text.delta', text: `Your key is ${KEY.slice(0, 6)}` },
      { type: 'text.delta', text: `${KEY.slice(6)} and the dir ${SCRATCH.slice(0, 5)}` },
      { type: 'text.delta', text: `${SCRATCH.slice(5)}.` },
      { type: 'tool.started', callId: 'c1', name: 'weather', input: { path: `${SCRATCH}/a` } },
    ]);
    const events = await collect(engine.run(request({ tools: [weather] })));
    const deltas = events.flatMap((event) => (event.type === 'text.delta' ? [event.text] : []));
    expect(deltas.join('')).toBe('Your key is [redacted] and the dir [workspace].');
    // No delta ever carried the start of either: each was held until it was whole.
    expect(deltas.some((delta) => delta.includes(KEY.slice(0, 4)))).toBe(false);
    expect(deltas.some((delta) => delta.includes(SCRATCH.slice(0, 5)))).toBe(false);
    expect(events.find((event) => event.type === 'tool.started')).toMatchObject({
      input: { path: '[workspace]/a' },
    });
  });

  it('ends a refused turn as failed with the refused kind, and keeps the key out of its error', async () => {
    const engine = new FakeBotEngine(() => [
      { type: 'done', reason: 'failed', error: `Declined for ${KEY}`, failure: 'refused' },
    ]);
    expect(await collect(engine.run(request()))).toEqual([
      { type: 'done', reason: 'failed', error: 'Declined for [redacted]', failure: 'refused' },
    ]);
  });

  it('ends at once as cancelled on abort, without waiting for the engine to notice', async () => {
    const controller = new AbortController();
    let release: () => void = () => {
      throw new Error('The script never started');
    };
    const engine = new FakeBotEngine(async function* (): AsyncGenerator<FakeScriptEvent> {
      yield { type: 'text.delta', text: 'Working' };
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      yield { type: 'text.done', text: 'too late' };
    });
    const events: BotEngineEvent[] = [];
    for await (const event of engine.run(request({ signal: controller.signal }))) {
      events.push(event);
      if (event.type === 'text.delta') controller.abort();
    }
    release();
    expect(events).toEqual([
      { type: 'text.delta', text: 'Working' },
      { type: 'done', reason: 'cancelled' },
    ]);
  });
});

/** An engine written straight against the abstract port, as an outside SDK would be. */
class BareEngine extends BotEngine {
  constructor(private readonly events: BotEngineEvent[]) {
    super();
  }

  async *run(): AsyncGenerator<BotEngineEvent> {
    yield* this.events;
  }
}

describe('what the own loop offers beside the request’s tools', () => {
  // What breaks this: a bot on the own loop promised web search or a
  // to-do list in its prompt, which that loop does not run.
  it.each(['anthropic', 'glm', 'deepseek', 'openai', 'xai', 'gemini'] as const)(
    'offers nothing of its own on %s',
    (provider) => {
      expect(engineCapabilities(provider, 'own')).toEqual([]);
    },
  );
});

describe('BotEngine.complete', () => {
  // What breaks this: a portable SDK assuming an outside engine can wrap
  // itself in the stream guard, which only this package's engines reach.
  it('offers no stream guard to an engine outside the package', () => {
    expect(Object.keys(agents)).not.toContain('guardTurn');
  });

  it('answers the text.done blocks joined by a blank line, and ignores deltas', async () => {
    const engine = new FakeBotEngine(() => [
      { type: 'text.delta', text: 'streamed only' },
      { type: 'text.done', text: 'First.' },
      { type: 'text.done', text: 'Second. ' },
    ]);
    expect(await engine.completeWithUsage(request())).toEqual({
      text: 'First.\n\nSecond.',
      usage: null,
    });
  });

  // What breaks this: an outside engine that skips the shared guard leaving
  // its caller with an empty answer instead of a failure.
  it('trusts a bare engine’s stream: one with no done resolves with the text so far', async () => {
    expect(await new BareEngine([]).complete(request())).toBe('');
    expect(await new BareEngine([{ type: 'text.done', text: 'Partial' }]).complete(request())).toBe(
      'Partial',
    );
  });

  it('rejects a refusal as BotCompletionError with its kind, not as an LlmError', async () => {
    const engine = new FakeBotEngine(() => [
      { type: 'done', reason: 'failed', error: 'Declined.', failure: 'refused' },
    ]);
    const thrown = await engine.complete(request()).catch((error: unknown) => error);
    expect(thrown).toBeInstanceOf(BotCompletionError);
    expect(thrown).not.toBeInstanceOf(LlmError);
    expect(thrown).toMatchObject({ message: 'Declined.', failure: 'refused' });
  });

  it('rejects max_steps with no kind, the same as a cancel', async () => {
    const engine = new FakeBotEngine(() => [{ type: 'done', reason: 'max_steps' }]);
    await expect(engine.complete(request())).rejects.toMatchObject({
      name: 'BotCompletionError',
      message: 'The completion ended max_steps.',
      failure: null,
    });
  });
});

describe('engineLlm, a bot engine behind LlmService', () => {
  const binding = { provider: 'anthropic', apiKey: KEY, model: 'test-model' } as const;
  const ask = { messages: [{ role: 'user' as const, content: 'Summarize.' }] };

  // What breaks this: a caller that bills from `LlmCompletion.usage` reading
  // nothing for a completion the engine did report.
  it('drops the usage and finish reason the engine reported', async () => {
    const engine = new FakeBotEngine(() => [
      { type: 'text.done', text: 'Short.' },
      { type: 'usage', inputTokens: 12, outputTokens: 3 },
    ]);
    expect(await engineLlm(engine, binding).complete(ask)).toEqual({
      text: 'Short.',
      model: 'test-model',
      provider: 'anthropic',
      finishReason: null,
      usage: null,
    });
  });

  it('rejects a rate limit as the shared LlmRateLimitError, but every other failure outside LlmError', async () => {
    const resetAt = new Date('2026-12-21T12:00:00Z');
    const limited = new FakeBotEngine(() => [
      {
        type: 'done',
        reason: 'failed',
        error: 'slow down',
        failure: 'rate_limit',
        rateLimit: { resetAt },
      },
    ]);
    await expect(engineLlm(limited, binding).complete(ask)).rejects.toMatchObject({
      name: 'LlmRateLimitError',
      code: 'rate_limited',
      provider: 'anthropic',
      resetAt,
    });

    const refused = new FakeBotEngine(() => [
      { type: 'done', reason: 'failed', error: 'Declined.', failure: 'refused' },
    ]);
    const thrown = await engineLlm(refused, binding)
      .complete(ask)
      .catch((error: unknown) => error);
    expect(thrown).toBeInstanceOf(BotCompletionError);
    expect(thrown).not.toBeInstanceOf(LlmError);
    expect(thrown).not.toBeInstanceOf(LlmRateLimitError);
  });

  // What breaks this: a caller that tells a cancel from a timeout by
  // `LlmError.code`, as it does for the deployment's LLM, reading neither.
  it.each([
    ['the caller’s signal', { signal: AbortSignal.abort() }],
    ['the timeout', { timeoutMs: 1 }],
  ])(
    'rejects a stop by %s as a cancelled BotCompletionError, not LlmError aborted or timeout',
    async (_, stop) => {
      const engine = new FakeBotEngine(async function* (turn): AsyncGenerator<FakeScriptEvent> {
        await new Promise((resolve) =>
          turn.signal.addEventListener('abort', resolve, { once: true }),
        );
        yield { type: 'text.done', text: 'late' };
      });
      const thrown = await engineLlm(engine, binding)
        .complete({ ...ask, ...stop })
        .catch((error: unknown) => error);
      expect(thrown).toBeInstanceOf(BotCompletionError);
      expect(thrown).not.toBeInstanceOf(LlmError);
      expect(thrown).toMatchObject({ message: 'The completion ended cancelled.', failure: null });
    },
  );
});
