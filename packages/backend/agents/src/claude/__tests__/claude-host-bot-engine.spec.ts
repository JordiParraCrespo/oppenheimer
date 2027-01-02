/**
 * A turn on the bot's home host: what the host is asked to run, and how the
 * lines it streams back become the engine's events. The stream is a real
 * `claude -p --output-format stream-json --include-partial-messages` run,
 * trimmed (`fixtures/claude-stream.jsonl`); the transport is scripted.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BotEngineEvent, BotHostTurn, BotTurnRequest } from '../../bot-engine';
import {
  ClaudeHostBotEngine,
  HostShellBlockedError,
  type HostTurnChunk,
  type HostTurnStart,
  HostTurnTransport,
} from '../claude-host-bot-engine';

const LINES = readFileSync(join(__dirname, 'fixtures', 'claude-stream.jsonl'), 'utf8')
  .split('\n')
  .filter(Boolean);
const CONVERSATION = 'de2566cf-00e6-436f-8217-2950a7f8d37a';
const KEY = 'sk-test-secret-key-0123456789';

class ScriptedTransport extends HostTurnTransport {
  started: HostTurnStart[] = [];
  stopped = false;
  constructor(private readonly script: (signal: AbortSignal) => AsyncIterable<HostTurnChunk>) {
    super();
  }
  start(start: HostTurnStart, signal: AbortSignal): AsyncIterable<HostTurnChunk> {
    this.started.push(start);
    signal.addEventListener('abort', () => {
      this.stopped = true;
    });
    return this.script(signal);
  }
}

const ended = (over: Partial<Extract<HostTurnChunk, { type: 'ended' }>> = {}): HostTurnChunk => ({
  type: 'ended',
  exitCode: 0,
  stopped: false,
  timedOut: false,
  stderr: '',
  ...over,
});

async function* replay(lines: string[], end: HostTurnChunk = ended()) {
  for (const line of lines) yield { type: 'line' as const, line };
  yield end;
}

function hostTurn(over: Partial<BotHostTurn> = {}): BotHostTurn & { kept: string[] } {
  const kept: string[] = [];
  return {
    hostId: 'host-1',
    home: 'bot-1',
    remember: async (conversation) => {
      kept.push(conversation);
    },
    kept,
    ...over,
  };
}

function request(host: BotHostTurn, over: Partial<BotTurnRequest> = {}): BotTurnRequest {
  return {
    provider: 'anthropic',
    apiKey: KEY,
    model: 'model-placeholder',
    systemPrompt: 'You are Ledger.',
    history: [
      { role: 'user', text: 'Earlier question' },
      { role: 'assistant', text: 'Earlier answer' },
    ],
    message: 'Run the report',
    tools: [],
    signal: new AbortController().signal,
    host,
    ...over,
  };
}

async function collect(events: AsyncIterable<BotEngineEvent>): Promise<BotEngineEvent[]> {
  const out: BotEngineEvent[] = [];
  for await (const event of events) out.push(event);
  return out;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('ClaudeHostBotEngine', () => {
  it('turns a real stream into text, usage and one completed done, and keeps the conversation it names', async () => {
    const host = hostTurn();
    const transport = new ScriptedTransport(() => replay(LINES));
    const events = await collect(new ClaudeHostBotEngine(transport).run(request(host)));

    const text = events
      .flatMap((event) => (event.type === 'text.delta' ? [event.text] : []))
      .join('');
    expect(text).toBe('pong');
    expect(events.some((event) => event.type === 'usage')).toBe(true);
    expect(events.at(-1)).toMatchObject({ type: 'done', reason: 'completed' });
    expect(events.filter((event) => event.type === 'done')).toHaveLength(1);
    expect(host.kept).toEqual([CONVERSATION]);
  });

  it('opens a chat on the host with its transcript, and continues one with the message alone', async () => {
    const transport = new ScriptedTransport(() => replay(LINES));
    const engine = new ClaudeHostBotEngine(transport);

    await collect(engine.run(request(hostTurn())));
    await collect(engine.run(request(hostTurn({ conversation: CONVERSATION }))));

    const [first, next] = transport.started;
    expect(first.conversation).toBeUndefined();
    expect(first.message).toContain('<transcript>');
    expect(first.message).toContain('Earlier answer');
    expect(first.message.endsWith('Run the report')).toBe(true);
    expect(next.conversation).toBe(CONVERSATION);
    expect(next.message).toBe('Run the report');
  });

  // What breaks this: a host turn that cannot reach Oppenheimer's tools, a
  // call run outside the turn (no steering, no cards), or a manual that never
  // says Claude Code names them mcp__oppenheimer__<name>, so the model calls
  // the plain name and nothing runs.
  it('serves a home’s turn its tools: listed for the host, run here when it calls one, named in its manual', async () => {
    const run = vi.fn(async () => ({ content: 'Reacted.' }));
    const tools = [
      { name: 'react', description: 'React.', inputSchema: { type: 'object' }, run },
      {
        name: 'search_mail',
        description: 'Search.',
        inputSchema: {},
        readOnly: true,
        deferrable: true,
        run,
      },
    ];
    let answered: unknown;
    const transport: ScriptedTransport = new ScriptedTransport(async function* (signal) {
      answered = await transport.started[0]?.tools?.call(
        'react',
        { emoji: '👍' },
        'toolu_1',
        signal,
      );
      yield* replay(LINES);
    });
    const files = {
      bot: { id: 'bot-1', name: 'Ledger', workspaceId: 'ws-1' },
      manual: '# Manual',
      userFile: 'About you',
      seed: {},
      turnId: 'turn-1',
    };
    await collect(new ClaudeHostBotEngine(transport).run(request(hostTurn({ files }), { tools })));
    const [started] = transport.started;
    expect(started?.tools?.list).toEqual([
      expect.objectContaining({ name: 'react', alwaysLoad: true, readOnly: false }),
      expect.objectContaining({ name: 'search_mail', alwaysLoad: false, readOnly: true }),
    ]);
    expect(run).toHaveBeenCalledWith({ emoji: '👍' }, expect.anything());
    expect(answered).toMatchObject({ text: 'Reacted.', isError: false });
    expect(started?.files?.manual).toContain('mcp__oppenheimer__send_to_session');
  });

  // What breaks this: a call the host's end cancelled still taking what the
  // person sent from the queue, where nothing will ever deliver it.
  it('takes what the person sent meanwhile only for a call still running, never for one the host cancelled', async () => {
    const take = vi.fn(async () => [{ id: 'message-1', text: 'Use March instead.' }]);
    const tools = [
      {
        name: 'react',
        description: 'React.',
        inputSchema: { type: 'object' },
        run: async () => ({ content: 'Reacted.' }),
      },
    ];
    const answers: unknown[] = [];
    const transport: ScriptedTransport = new ScriptedTransport(async function* () {
      const call = transport.started[0]?.tools?.call;
      const gone = new AbortController();
      gone.abort();
      answers.push(await call?.('react', {}, 'toolu_1', gone.signal));
      answers.push(await call?.('react', {}, 'toolu_2', new AbortController().signal));
      yield* replay(LINES);
    });
    await collect(
      new ClaudeHostBotEngine(transport).run(request(hostTurn(), { tools, steering: { take } })),
    );
    expect(take).toHaveBeenCalledTimes(1);
    expect(answers[0]).toMatchObject({ steered: '' });
    expect(answers[1]).toMatchObject({ steered: expect.stringContaining('Use March instead.') });
  });

  // What breaks this: the manual sent twice, as AGENTS.md and again as an
  // appended system prompt, or a home's files dropped on the way to the host.
  it('sends a home’s turn its files, with the manual in their place of the system prompt', async () => {
    const transport = new ScriptedTransport(() => replay(LINES));
    const files = {
      bot: { id: 'bot-1', name: 'Ledger', workspaceId: 'ws-1' },
      manual: '# Manual',
      userFile: 'About you',
      seed: { soul: 'Soul' },
      turnId: 'turn-1',
    };
    await collect(new ClaudeHostBotEngine(transport).run(request(hostTurn({ files }))));
    await collect(new ClaudeHostBotEngine(transport).run(request(hostTurn())));
    const [home, bare] = transport.started;
    expect(home.files).toEqual(files);
    expect(home.systemPrompt).toBe('');
    expect(bare.files).toBeUndefined();
    expect(bare.systemPrompt).toBe('You are Ledger.');
  });

  it('sends a GLM key as a bearer token to the GLM endpoint, and an Anthropic key as a key', async () => {
    const transport = new ScriptedTransport(() => replay(LINES));
    const engine = new ClaudeHostBotEngine(transport);
    await collect(engine.run(request(hostTurn(), { provider: 'glm' })));
    await collect(engine.run(request(hostTurn())));

    expect(transport.started[0].credential).toMatchObject({ apiKey: KEY, bearer: true });
    expect(transport.started[0].credential.baseUrl).toMatch(/^https:\/\//);
    expect(transport.started[1].credential).toEqual({ apiKey: KEY, bearer: false });
  });

  it.each(['glm', 'anthropic'] as const)(
    'sends a %s key to the endpoint the turn names',
    async (provider) => {
      const transport = new ScriptedTransport(() => replay(LINES));
      const baseUrl = 'https://proxy.test';
      await collect(
        new ClaudeHostBotEngine(transport).run(request(hostTurn(), { provider, baseUrl })),
      );
      expect(transport.started[0].credential.baseUrl).toBe(baseUrl);
    },
  );

  // What breaks this: a subscription token handed to the host as an API key
  // (`ANTHROPIC_API_KEY`), which Anthropic refuses.
  it('tells the host when an Anthropic key is a Claude subscription token', async () => {
    const transport = new ScriptedTransport(() => replay(LINES));
    const engine = new ClaudeHostBotEngine(transport);
    await collect(engine.run(request(hostTurn(), { apiKey: 'sk-ant-oat01-placeholder' })));
    expect(transport.started[0].credential).toEqual({
      apiKey: 'sk-ant-oat01-placeholder',
      bearer: false,
      subscription: true,
    });
  });

  it('refuses a provider Claude Code does not serve, without asking the host', async () => {
    const transport = new ScriptedTransport(() => replay(LINES));
    const events = await collect(
      new ClaudeHostBotEngine(transport).run(request(hostTurn(), { provider: 'openai' })),
    );
    expect(transport.started).toHaveLength(0);
    expect(events).toEqual([expect.objectContaining({ type: 'done', reason: 'failed' })]);
  });

  it('fails a host bot that has no home host, saying so, without asking any host', async () => {
    const transport = new ScriptedTransport(() => replay(LINES));
    const events = await collect(
      new ClaudeHostBotEngine(transport).run(request(hostTurn({ hostId: null }))),
    );
    expect(transport.started).toHaveLength(0);
    expect(events).toEqual([
      expect.objectContaining({
        type: 'done',
        reason: 'failed',
        error: expect.stringContaining('has none') as string,
      }),
    ]);
  });

  it('fails with the host’s own words when the run cannot start, without the key in them', async () => {
    const transport = new ScriptedTransport(() => {
      throw new Error(`This host's exec mode is off (key ${KEY})`);
    });
    const events = await collect(new ClaudeHostBotEngine(transport).run(request(hostTurn())));
    const done = events.at(-1);
    expect(done).toMatchObject({ type: 'done', reason: 'failed', failure: 'other' });
    expect(JSON.stringify(done)).toContain('exec mode is off');
    expect(JSON.stringify(done)).not.toContain(KEY);
  });

  it('names a host that blocks the bot’s shell, in the host’s own words and without the key', async () => {
    const transport = new ScriptedTransport(() => {
      throw new HostShellBlockedError(`This host's exec mode is off (key ${KEY})`);
    });
    const events = await collect(new ClaudeHostBotEngine(transport).run(request(hostTurn())));
    const done = events.at(-1);
    expect(done).toMatchObject({
      type: 'done',
      reason: 'failed',
      failure: 'host_blocked',
      error: expect.stringContaining('exec mode is off') as string,
    });
    expect(JSON.stringify(done)).not.toContain(KEY);
  });

  it('fails a run that ended before Claude Code said how it went, with what it printed on stderr', async () => {
    const transport = new ScriptedTransport(() =>
      replay(LINES.slice(0, 3), ended({ exitCode: 1, stderr: 'Invalid API key' })),
    );
    const events = await collect(new ClaudeHostBotEngine(transport).run(request(hostTurn())));
    expect(events.at(-1)).toMatchObject({ type: 'done', reason: 'failed' });
    expect(JSON.stringify(events.at(-1))).toContain('Invalid API key');
  });

  it('fails a run the host stopped for running past its time', async () => {
    const transport = new ScriptedTransport(() =>
      replay(LINES.slice(0, 3), ended({ exitCode: null, timedOut: true })),
    );
    const events = await collect(new ClaudeHostBotEngine(transport).run(request(hostTurn())));
    expect(events.at(-1)).toMatchObject({ type: 'done', reason: 'failed' });
  });

  it('ends as cancelled at once on Stop, and stops the run on the host', async () => {
    const controller = new AbortController();
    const transport = new ScriptedTransport(async function* (signal) {
      yield { type: 'line', line: LINES[0] };
      controller.abort();
      await new Promise((resolve) => signal.addEventListener('abort', resolve));
    });
    const events = await collect(
      new ClaudeHostBotEngine(transport).run(request(hostTurn(), { signal: controller.signal })),
    );
    expect(events.at(-1)).toMatchObject({ type: 'done', reason: 'cancelled' });
    expect(transport.stopped).toBe(true);
  });

  it('says it is working while the model writes a long tool input, at most once every ten seconds', async () => {
    // A bot writing a whole file in one call streamed for minutes with no
    // text, and the API's idle watch stopped the turn as a silent model.
    let now = 1_000_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    const delta = (json: string) =>
      JSON.stringify({
        type: 'stream_event',
        event: {
          type: 'content_block_delta',
          index: 1,
          delta: { type: 'input_json_delta', partial_json: json },
        },
        parent_tool_use_id: null,
        session_id: CONVERSATION,
      });
    const transport = new ScriptedTransport(async function* () {
      for (const [at, json] of [
        [0, '{"pa'],
        [4_000, 'th":'],
        [12_000, '"x"}'],
      ] as const) {
        now = 1_000_000 + at;
        yield { type: 'line' as const, line: delta(json) };
      }
      yield ended();
    });

    const events = await collect(new ClaudeHostBotEngine(transport).run(request(hostTurn())));

    expect(events.filter((event) => event.type === 'working')).toHaveLength(2);
    expect(events.some((event) => event.type === 'text.delta')).toBe(false);
  });

  it('skips a line that is not an event instead of failing the turn', async () => {
    const transport = new ScriptedTransport(() => replay(['not json', ...LINES]));
    const events = await collect(new ClaudeHostBotEngine(transport).run(request(hostTurn())));
    expect(events.at(-1)).toMatchObject({ type: 'done', reason: 'completed' });
  });
});
