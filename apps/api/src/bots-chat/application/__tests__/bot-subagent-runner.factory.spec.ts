import type { BotEngineEvent, BotEngineTool, BotTurnRequest } from '@oppenheimer/backend-agents';
import { type Clock, Duration, FakeClock, Time } from '@oppenheimer/backend-core';
import type { BotId, BotStreamEvent } from '@oppenheimer/shared';
import { testId } from '../../../__tests__/ids.spec-support';
import { botEngineFake } from '../../../__tests__/platform-fakes.spec-support';
import { botStreamFake } from '../../__tests__/bot-chat-ports.spec-support';
import { CALL_CLOCK } from '../../__tests__/call-clock.spec-support';
import { SUBAGENT_CONCURRENCY } from '../../domain/turns/bot-subagent.policy';
import { BotSubagentRunnerFactory } from '../turns/bot-subagent-runner.factory';

/**
 * How `delegate`'s children run: on the turn's provider, model and key, each
 * a turn of its own with only its task and the tools it was handed, no more
 * than `SUBAGENT_CONCURRENCY` at once, each ending with a run that says how,
 * so one failing never fails the rest, and all of them stopped with the
 * turn. The engine is a double that answers each task as the spec says.
 */
const MODEL = { provider: 'anthropic', apiKey: 'sk-key', model: 'claude-x', effort: null } as const;
const TURN = { botId: testId<BotId>('bot-1'), turnId: 'turn-1' };

type Script = (request: BotTurnRequest) => AsyncIterable<BotEngineEvent>;

function setup(script: Script, clock: Clock = CALL_CLOCK) {
  const requests: BotTurnRequest[] = [];
  const engine = botEngineFake({
    run: (request: BotTurnRequest) => {
      requests.push(request);
      return script(request);
    },
  });
  const published: BotStreamEvent[] = [];
  const stream = botStreamFake({
    publish: async (_botId: string, event: BotStreamEvent) => {
      published.push(event);
    },
  });
  return { requests, published, factory: new BotSubagentRunnerFactory(engine, stream, clock) };
}

/** A child that calls a tool, writes `text`, and ends as told. */
function answering(
  text: (task: string) => string,
  end: Extract<BotEngineEvent, { type: 'done' }> = { type: 'done', reason: 'completed' },
): Script {
  return async function* (request) {
    yield { type: 'tool.started', callId: 'c1', name: 'list_hosts', input: {} };
    yield { type: 'usage', inputTokens: 100, outputTokens: 20 };
    yield { type: 'text.done', text: text(request.message) };
    yield end;
  };
}

/** Resolves when the signal aborts, as an engine's stream does once stopped. */
const aborted = (signal: AbortSignal) =>
  new Promise<void>((resolve) => signal.addEventListener('abort', () => resolve(), { once: true }));

const tool: BotEngineTool = {
  name: 'list_hosts',
  description: 'Lists hosts.',
  inputSchema: { type: 'object' },
  run: async () => ({ content: 'none' }),
};

describe('BotSubagentRunnerFactory', () => {
  it('runs each task as its own turn on the turn’s model, with only its task and tools, and reports it in order', async () => {
    const { requests, factory } = setup(answering((task) => `Found ${task}`));
    const runner = factory.create(MODEL, 'Oppie', [tool], TURN);

    const runs = await runner.run(
      [{ task: 'alpha' }, { task: 'beta', context: 'repo acme/api' }],
      new AbortController().signal,
    );

    expect(runs.map((run) => [run.task, run.status, run.result])).toEqual([
      ['alpha', 'completed', 'Found alpha'],
      ['beta', 'completed', 'Found beta\n\nContext from the bot:\nrepo acme/api'],
    ]);
    expect(runs[0]).toMatchObject({
      toolCalls: ['list_hosts'],
      inputTokens: 100,
      outputTokens: 20,
    });
    for (const request of requests) {
      expect(request).toMatchObject({ ...MODEL, history: [], tools: [tool], maxSteps: 8 });
      expect(request.systemPrompt).toContain('working for the bot Oppie');
      expect(request.systemPrompt).toContain('You can only read');
    }
  });

  // What breaks this: children sent with no key, or all with one, so the
  // provider routes each step of a child away from the prefix it cached.
  it('names each child to the prompt cache by its turn and place, never by the parent chat', async () => {
    const { requests, factory } = setup(answering((task) => `Found ${task}`));
    const runner = factory.create({ ...MODEL, cacheKey: 'parent-chat' }, 'Oppie', [tool], TURN);

    await runner.run([{ task: 'alpha' }, { task: 'beta' }], new AbortController().signal);

    // The children run side by side, so which reaches the engine first is the
    // scheduler's: each is keyed by its own place, whatever the order.
    const keys = requests.map((request) => [request.message, request.cacheKey]);
    expect(keys).toHaveLength(2);
    expect(keys).toEqual(
      expect.arrayContaining([
        ['alpha', `${TURN.turnId}:subagent:0`],
        ['beta', `${TURN.turnId}:subagent:1`],
      ]),
    );
  });

  it('tells the chat where each child is as it moves, under the delegate call, until all have ended', async () => {
    const { published, factory } = setup(answering((task) => `Found ${task}`));

    await factory
      .create(MODEL, 'Oppie', [tool], TURN)
      .run([{ task: 'alpha' }, { task: 'beta' }], new AbortController().signal, 'call-9');

    const frames = published.flatMap((event) => (event.type === 'subagents' ? [event] : []));
    expect(frames.every((frame) => frame.callId === 'call-9' && frame.turnId === 'turn-1')).toBe(
      true,
    );
    expect(frames[0]?.runs.map((run) => run.state)).toEqual(['queued', 'queued']);
    expect(
      frames.some((frame) =>
        frame.runs.some((run) => run.state === 'running' && run.toolCalls[0] === 'list_hosts'),
      ),
    ).toBe(true);
    const last = frames.at(-1)?.runs ?? [];
    expect(last.map((run) => [run.task, run.state, run.toolCalls])).toEqual([
      ['alpha', 'completed', ['list_hosts']],
      ['beta', 'completed', ['list_hosts']],
    ]);
    expect(last.every((run) => run.startedAt !== null && run.durationMs !== null)).toBe(true);
  });

  it('tells the chat nothing when the call has no id to show it under', async () => {
    const { published, factory } = setup(answering(() => 'ok'));

    await factory
      .create(MODEL, 'Oppie', [], TURN)
      .run([{ task: 'alpha' }], new AbortController().signal);

    expect(published).toEqual([]);
  });

  it(`never runs more than ${SUBAGENT_CONCURRENCY} children at once`, async () => {
    let running = 0;
    let started = 0;
    let most = 0;
    // Every child holds until the first full batch has started, so the peak
    // is what the runner allows, not how fast a timer fires under load.
    let open = () => {};
    const full = new Promise<void>((resolve) => {
      open = resolve;
    });
    const { factory } = setup(async function* () {
      running++;
      started++;
      most = Math.max(most, running);
      if (started === SUBAGENT_CONCURRENCY) open();
      await full;
      running--;
      yield { type: 'text.done', text: 'ok' };
      yield { type: 'done', reason: 'completed' };
    });

    const runs = await factory.create(MODEL, 'Oppie', [], TURN).run(
      ['a', 'b', 'c', 'd'].map((task) => ({ task })),
      new AbortController().signal,
    );

    expect(runs).toHaveLength(4);
    expect(most).toBe(SUBAGENT_CONCURRENCY);
  });

  it('keeps the others’ answers when one child fails, saying why it failed and what it had written', async () => {
    const { factory } = setup(async function* (request) {
      if (request.message === 'bad') {
        yield { type: 'text.done', text: 'Half way' };
        yield { type: 'done', reason: 'failed', error: 'model overloaded' };
        return;
      }
      yield { type: 'text.done', text: 'All good' };
      yield { type: 'done', reason: 'completed' };
    });

    const runs = await factory
      .create(MODEL, 'Oppie', [], TURN)
      .run([{ task: 'good' }, { task: 'bad' }], new AbortController().signal);

    expect(runs.map((run) => run.status)).toEqual(['completed', 'failed']);
    expect(runs[0]?.result).toBe('All good');
    expect(runs[1]?.result).toBe('model overloaded\n\nWhat it had written:\nHalf way');
  });

  it('says a child whose engine threw could not start, as a code', async () => {
    // biome-ignore lint/correctness/useYield: it throws before it says anything
    const { factory } = setup(async function* () {
      throw new Error('spawn ENOENT');
    });
    const [run] = await factory
      .create(MODEL, 'Oppie', [], TURN)
      .run([{ task: 'alpha' }], new AbortController().signal);
    expect(run).toMatchObject({
      status: 'failed',
      result: 'It could not start.',
      cause: { code: 'notStarted' },
    });
  });

  it('says a child that ran and failed with no words so, never that it could not start', async () => {
    const { factory } = setup(async function* () {
      yield { type: 'tool.started', callId: 'c1', name: 'list_hosts', input: {} };
      yield { type: 'done', reason: 'failed' };
    });
    const [run] = await factory
      .create(MODEL, 'Oppie', [tool], TURN)
      .run([{ task: 'alpha' }], new AbortController().signal);
    expect(run).toMatchObject({ toolCalls: ['list_hosts'], cause: { code: 'failedUnsaid' } });
  });

  it('stops every child, running or waiting, when the turn is stopped, and reports each cancelled', async () => {
    const signals: AbortSignal[] = [];
    const { factory } = setup(async function* (request) {
      signals.push(request.signal);
      await aborted(request.signal);
      // An engine cut short may call it a failure: the turn's stop says otherwise.
      yield { type: 'done', reason: 'failed' };
    });
    const turn = new AbortController();

    const pending = factory.create(MODEL, 'Oppie', [], TURN).run(
      ['a', 'b', 'c', 'd'].map((task) => ({ task })),
      turn.signal,
    );
    await vi.waitFor(() => expect(signals).toHaveLength(SUBAGENT_CONCURRENCY));
    turn.abort();
    const runs = await pending;

    expect(runs.map((run) => run.status)).toEqual([
      'cancelled',
      'cancelled',
      'cancelled',
      'cancelled',
    ]);
    expect(signals.every((signal) => signal.aborted)).toBe(true);
    expect(runs[0]).toMatchObject({
      result: 'Stopped with the turn.',
      written: '',
      cause: { code: 'stoppedWithTurn' },
    });
  });

  describe('how long a child took', () => {
    const NOW = Date.parse('2026-12-23T12:00:00.000Z');

    /** One child that takes `elapsedMs` while the wall clock steps by `stepMs`. */
    async function timed(startMs: number, elapsedMs: number, stepMs: number) {
      let monotonic = startMs;
      vi.spyOn(performance, 'now').mockImplementation(() => monotonic);
      const clock = new FakeClock(Time.fromEpochMilliseconds(NOW));
      const { published, factory } = setup(async function* () {
        monotonic += elapsedMs;
        clock.advance(Duration.milliseconds(stepMs));
        yield { type: 'done', reason: 'completed' };
      }, clock);
      const [run] = await factory
        .create(MODEL, 'Oppie', [], TURN)
        .run([{ task: 'alpha' }], new AbortController().signal, 'call-9');
      const last = published.at(-1);
      return { run, shown: last?.type === 'subagents' ? last.runs[0] : undefined };
    }

    afterEach(() => {
      vi.restoreAllMocks();
    });

    // What breaks this: a duration read off the wall clock, so a clock
    // corrected mid-run stores a negative one, or an hour nobody waited.
    it.each([
      ['set back an hour', -3_600_000],
      ['set on an hour', 3_600_000],
    ])(
      'is what passed when the clock is %s, and its start stays the instant it began',
      async (_, step) => {
        const { run, shown } = await timed(5_000, 1_500, step);
        expect(run?.durationMs).toBe(1_500);
        expect(shown).toMatchObject({ startedAt: '2026-12-23T12:00:00.000Z', durationMs: 1_500 });
      },
    );

    // The stored run and the stream's schema both hold a whole number.
    it.each([
      [1_500.4, 1_500],
      [1_500.5, 1_501],
      [0, 0],
    ])(
      'is whole milliseconds, counted from a timer that reads zero: %d as %d',
      async (elapsed, ms) => {
        const { run } = await timed(0, elapsed, 0);
        expect(run?.durationMs).toBe(ms);
      },
    );

    it('is nothing for a child cancelled before it started, which has no start', async () => {
      const { published, factory } = setup(answering(() => 'never'));
      const turn = new AbortController();
      turn.abort();
      vi.spyOn(performance, 'now').mockReturnValue(7.25);
      const [run] = await factory
        .create(MODEL, 'Oppie', [], TURN)
        .run([{ task: 'alpha' }], turn.signal, 'call-9');
      expect(run).toMatchObject({ status: 'cancelled', durationMs: 0 });
      const last = published.at(-1);
      expect(last?.type === 'subagents' && last.runs[0]).toMatchObject({
        state: 'cancelled',
        startedAt: null,
        durationMs: 0,
      });
    });
  });
});
