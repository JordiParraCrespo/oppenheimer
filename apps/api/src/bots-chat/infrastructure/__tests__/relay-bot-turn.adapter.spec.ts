import { type Clock, Duration, FakeClock } from '@oppenheimer/backend-core';
import { runnerLinkFake } from '../../../links/__tests__/runner-link.spec-support';
import { CALL_CLOCK } from '../../__tests__/call-clock.spec-support';
import 'reflect-metadata';
import type {
  HostTurnChunk,
  HostTurnStart,
  HostTurnTools,
  ToolAnswer,
} from '@oppenheimer/backend-agents';
import { HostShellBlockedError } from '@oppenheimer/backend-agents';
import {
  BOT_TURN_MESSAGE_MAX_CHARS,
  BOT_TURN_OUTPUT_LINE_MAX_CHARS,
  BOT_TURN_SYSTEM_PROMPT_MAX_CHARS,
  botToolListedSchema,
  botToolResultSchema,
  botTurnSchema,
  botTurnStopSchema,
  LINK_MAX_FRAME_BYTES,
  type RunnerCapability,
} from '@oppenheimer/shared/protocol';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LinkRegistryPort, RunnerLink } from '../../../links/application/link-registry.port';
import { InProcessLinkStreams } from '../../../links/infrastructure/in-process-link-streams.adapter';
import { BOT_HOST_TURN_SECONDS, BotTurnLinkMapper } from '../bot-turn-link.mapper';
import {
  answerToolCall,
  BOT_HOST_TURN_GRACE_MS,
  BOT_HOST_TURN_LINK_CHECK_MS,
  RelayBotTurnAdapter,
} from '../relay-bot-turn.adapter';

/**
 * A bot's turn over the link: a `bot.turn` the protocol accepts, then the
 * lines of the output frames that name it, in order, and its end; a refusal
 * as an error; Stop as `bot.turn.stop`; a link that drops as an error rather
 * than a turn that waits for ever. The runner's side is
 * `internal/host/adapters/linkhandler/bot_turn_test.go`.
 */

const HOST = 'd0c6e4f2-3041-4c5d-8e6f-70819203b4c5';
const START: HostTurnStart = {
  hostId: HOST,
  home: 'bot-1',
  message: 'hello',
  systemPrompt: 'You are Ops.',
  model: 'model-under-test',
  credential: { apiKey: 'sk-test', bearer: false },
};

function harness(
  capabilities: RunnerCapability[] = ['bot.turn'],
  present = true,
  clock: Clock = CALL_CLOCK,
) {
  const link = runnerLinkFake({
    hostId: HOST,
    capabilities,
    send: vi.fn().mockReturnValue(true),
  });
  let current: RunnerLink | undefined = present ? link : undefined;
  const links: LinkRegistryPort = {
    register: vi.fn(),
    unregister: vi.fn(),
    nextEpoch: vi.fn(),
    find: vi.fn(() => current),
  };
  const streams = new InProcessLinkStreams();
  return {
    link,
    streams,
    adapter: new RelayBotTurnAdapter(links, streams, clock),
    dropLink: () => {
      current = undefined;
    },
  };
}

function sentTurn(link: RunnerLink) {
  return botTurnSchema.strict().parse(vi.mocked(link.send).mock.calls[0]?.[0]);
}

async function collect(chunks: AsyncIterable<HostTurnChunk>): Promise<HostTurnChunk[]> {
  const all: HostTurnChunk[] = [];
  for await (const chunk of chunks) all.push(chunk);
  return all;
}

describe('RelayBotTurnAdapter', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('sends a bot.turn and yields the lines of its output, in order, then its end', async () => {
    const { adapter, link, streams } = harness();
    const run = collect(adapter.start(START, new AbortController().signal));
    await vi.waitFor(() => expect(link.send).toHaveBeenCalled());
    const { commandId } = sentTurn(link);
    streams.deliver(HOST, { type: 'bot.turn.output', commandId, seq: 0, lines: ['a', 'b'] });
    streams.deliver(HOST, { type: 'bot.turn.output', commandId, seq: 1, lines: ['c'] });
    streams.deliver(HOST, {
      type: 'bot.turn.ended',
      commandId,
      exitCode: 0,
      stopped: false,
      timedOut: false,
      outputs: 2,
      stderr: '',
      durationMs: 40,
    });
    await expect(run).resolves.toEqual([
      { type: 'line', line: 'a' },
      { type: 'line', line: 'b' },
      { type: 'line', line: 'c' },
      { type: 'ended', exitCode: 0, stopped: false, timedOut: false, stderr: '' },
    ]);
  });

  it('throws the host’s refusal in its own words', async () => {
    const { adapter, link, streams } = harness();
    const run = collect(adapter.start(START, new AbortController().signal));
    await vi.waitFor(() => expect(link.send).toHaveBeenCalled());
    streams.deliver(HOST, {
      type: 'command.failed',
      commandId: sentTurn(link).commandId,
      code: 'BOTTURN_001',
      detail: 'This host runs commands only in full mode.',
    });
    await expect(run).rejects.toThrow('This host runs commands only in full mode.');
    await expect(run).rejects.toBeInstanceOf(HostShellBlockedError);
  });

  it('does not say another refusal is the host blocking the shell', async () => {
    const { adapter, link, streams } = harness();
    const run = collect(adapter.start(START, new AbortController().signal));
    await vi.waitFor(() => expect(link.send).toHaveBeenCalled());
    streams.deliver(HOST, {
      type: 'command.failed',
      commandId: sentTurn(link).commandId,
      code: 'BOTTURN_002',
    });
    await expect(run).rejects.toThrow('The host refused the turn (BOTTURN_002).');
    await expect(run).rejects.not.toBeInstanceOf(HostShellBlockedError);
  });

  it('refuses an offline host and a runner without bot.turn, sending nothing', async () => {
    const offline = harness(['bot.turn'], false);
    await expect(
      collect(offline.adapter.start(START, new AbortController().signal)),
    ).rejects.toThrow('offline');
    const old = harness(['host.exec']);
    await expect(collect(old.adapter.start(START, new AbortController().signal))).rejects.toThrow(
      'update it',
    );
    expect(old.link.send).not.toHaveBeenCalled();
  });

  it('refuses a home turn to a runner that runs turns but keeps no home, sending nothing', async () => {
    const files = {
      bot: { id: 'd0c6e4f2-3041-4c5d-8e6f-70819203b4c6', name: 'Ledger', workspaceId: 'org-1' },
      manual: '# Manual',
      userFile: '',
      seed: {},
      turnId: 'd0c6e4f2-3041-4c5d-8e6f-70819203b4c7',
    };
    const old = harness(['bot.turn']);
    await expect(
      collect(
        old.adapter.start({ ...START, systemPrompt: '', files }, new AbortController().signal),
      ),
    ).rejects.toThrow('keep its home');
    expect(old.link.send).not.toHaveBeenCalled();
  });

  // What breaks this: a contact's turn sent to a runner that would run it in
  // the home with a shell (one older than `bot.guests`), or a guest turn that
  // carries the home's files or the tools a mix-up handed it.
  it('sends a guest’s turn only to a runner that keeps guests out of the home, with no files and no tools', async () => {
    const files = {
      bot: { id: 'd0c6e4f2-3041-4c5d-8e6f-70819203b4c6', name: 'Ledger', workspaceId: 'org-1' },
      manual: '# Manual',
      userFile: 'About Marta',
      seed: {},
      turnId: 'd0c6e4f2-3041-4c5d-8e6f-70819203b4c7',
    };
    const tools: HostTurnTools = { list: [], call: vi.fn() };
    const guest = { ...START, guest: true, files, tools };
    const old = harness(['bot.turn', 'bot.home', 'bot.tools']);
    await expect(collect(old.adapter.start(guest, new AbortController().signal))).rejects.toThrow(
      'answer contacts',
    );
    expect(old.link.send).not.toHaveBeenCalled();

    const { adapter, link } = harness(['bot.turn', 'bot.home', 'bot.tools', 'bot.guests']);
    void collect(adapter.start(guest, new AbortController().signal));
    await vi.waitFor(() => expect(link.send).toHaveBeenCalled());
    const sent = sentTurn(link);
    expect(sent).toMatchObject({ guest: true, systemPrompt: 'You are Ops.' });
    expect(sent).not.toHaveProperty('tools');
    expect(sent).not.toHaveProperty('manual');
    expect(sent).not.toHaveProperty('userFile');
    expect(sent).not.toHaveProperty('bot');
  });

  // What breaks this: a subscription's token handed to a runner that sends
  // it as an API key (refused by Anthropic), or the flag lost on the way.
  it('sends a turn on a Claude subscription only to a runner that knows its token', async () => {
    const turn = { ...START, credential: { ...START.credential, subscription: true } };
    const old = harness(['bot.turn']);
    await expect(collect(old.adapter.start(turn, new AbortController().signal))).rejects.toThrow(
      'Claude subscription',
    );
    expect(old.link.send).not.toHaveBeenCalled();

    const { adapter, link } = harness(['bot.turn', 'bot.subscription']);
    void collect(adapter.start(turn, new AbortController().signal));
    await vi.waitFor(() => expect(link.send).toHaveBeenCalled());
    expect(sentTurn(link).credential).toMatchObject({ subscription: true });
  });

  it('sends bot.turn.stop for the turn on Stop, and still yields the end the host sends', async () => {
    const { adapter, link, streams } = harness();
    const stop = new AbortController();
    const run = collect(adapter.start(START, stop.signal));
    await vi.waitFor(() => expect(link.send).toHaveBeenCalled());
    const { commandId } = sentTurn(link);
    stop.abort();
    expect(botTurnStopSchema.strict().parse(vi.mocked(link.send).mock.calls[1]?.[0])).toEqual({
      type: 'bot.turn.stop',
      commandId,
    });
    streams.deliver(HOST, {
      type: 'bot.turn.ended',
      commandId,
      exitCode: null,
      stopped: true,
      timedOut: false,
      outputs: 0,
      stderr: '',
      durationMs: 5,
    });
    await expect(run).resolves.toEqual([
      { type: 'ended', exitCode: null, stopped: true, timedOut: false, stderr: '' },
    ]);
  });

  it('gives up on a turn whose link dropped instead of waiting for ever', async () => {
    vi.useFakeTimers();
    const { adapter, link, dropLink } = harness();
    const run = collect(adapter.start(START, new AbortController().signal));
    const failed = expect(run).rejects.toThrow('dropped');
    await vi.waitFor(() => expect(link.send).toHaveBeenCalled());
    dropLink();
    await vi.advanceTimersByTimeAsync(BOT_HOST_TURN_LINK_CHECK_MS + 1);
    await failed;
  });

  // What breaks this: a host that stays linked and never says the end holding the bot's turns for ever.
  it('gives up on a host that never says the turn ended, only past the longest a turn may take', async () => {
    vi.useFakeTimers();
    const clock = new FakeClock(CALL_CLOCK.now());
    const { adapter, link } = harness(['bot.turn'], true, clock);
    const settled = vi.fn();
    const run = collect(adapter.start(START, new AbortController().signal));
    const failed = expect(run.finally(settled)).rejects.toThrow('never said the turn ended');
    await vi.waitFor(() => expect(link.send).toHaveBeenCalled());

    clock.advance(Duration.seconds(BOT_HOST_TURN_SECONDS));
    clock.advance(Duration.milliseconds(BOT_HOST_TURN_GRACE_MS));
    await vi.advanceTimersByTimeAsync(BOT_HOST_TURN_LINK_CHECK_MS + 1);
    expect(settled).not.toHaveBeenCalled();

    clock.advance(Duration.milliseconds(1));
    await vi.advanceTimersByTimeAsync(BOT_HOST_TURN_LINK_CHECK_MS + 1);
    await failed;
    expect(link.send).toHaveBeenLastCalledWith({
      type: 'bot.turn.stop',
      commandId: sentTurn(link).commandId,
    });
  });

  it('keeps the end of a message past the protocol’s ceiling, where the person’s words are, unsplit', () => {
    const tail = 'what I asked';
    const message = `${'🙂'.repeat(BOT_TURN_MESSAGE_MAX_CHARS)}${tail}`;
    const sent = BotTurnLinkMapper.toTurnMessage({ ...START, message });
    if (!sent) throw new Error('no message');
    expect(sent.message.length).toBeLessThanOrEqual(BOT_TURN_MESSAGE_MAX_CHARS);
    expect(sent.message.endsWith(tail)).toBe(true);
    // No lone low surrogate at the start.
    expect(sent.message.codePointAt(0)).toBe('🙂'.codePointAt(0));
    expect(() => botTurnSchema.strict().parse(sent)).not.toThrow();
  });

  it('fits the frame the runner reads, which closes the whole link past it, by dropping the oldest transcript', () => {
    const tail = 'what I asked';
    // Quotes escape to two bytes each: inside the protocol's ceiling, past the frame.
    const message = `${'"'.repeat(BOT_TURN_MESSAGE_MAX_CHARS - tail.length)}${tail}`;
    const sent = BotTurnLinkMapper.toTurnMessage({
      ...START,
      systemPrompt: 'é'.repeat(100_000),
      message,
    });
    if (!sent) throw new Error('no message');
    expect(Buffer.byteLength(JSON.stringify(sent))).toBeLessThanOrEqual(LINK_MAX_FRAME_BYTES);
    expect(sent.message.endsWith(tail)).toBe(true);
  });

  it('refuses a turn whose instructions alone do not fit the frame, sending nothing', async () => {
    const { adapter, link } = harness();
    const systemPrompt = '\u0001'.repeat(BOT_TURN_SYSTEM_PROMPT_MAX_CHARS);
    await expect(
      collect(adapter.start({ ...START, systemPrompt }, new AbortController().signal)),
    ).rejects.toThrow('too long');
    expect(link.send).not.toHaveBeenCalled();
  });

  // What breaks this: a fault after the turn started (saving its
  // conversation, a deadline) failed the chat while Claude Code ran on, held
  // the host's shell, and refused the bot's next turns until its own limit.
  it('stops the run on the host when it gives up on a turn before its end, and only then', async () => {
    const { adapter, link, streams } = harness();
    const turns = adapter.start(START, new AbortController().signal);
    const first = turns.next();
    await vi.waitFor(() => expect(link.send).toHaveBeenCalled());
    const { commandId } = sentTurn(link);
    streams.deliver(HOST, { type: 'bot.turn.output', commandId, seq: 0, lines: ['a'] });
    await first;
    await turns.throw(new Error('the conversation could not be saved')).catch(() => {});
    expect(link.send).toHaveBeenLastCalledWith({ type: 'bot.turn.stop', commandId });

    const ended = harness();
    const run = collect(ended.adapter.start(START, new AbortController().signal));
    await vi.waitFor(() => expect(ended.link.send).toHaveBeenCalled());
    const sent = sentTurn(ended.link);
    ended.streams.deliver(HOST, {
      type: 'bot.turn.ended',
      commandId: sent.commandId,
      exitCode: 0,
      stopped: false,
      timedOut: false,
      outputs: 0,
      stderr: '',
      durationMs: 1,
    });
    await run;
    expect(ended.link.send).toHaveBeenCalledTimes(1);
  });

  it('carries a home’s files on the turn, in the shape the protocol takes', () => {
    const files = {
      bot: { id: 'd0c6e4f2-3041-4c5d-8e6f-70819203b4c6', name: 'Ledger', workspaceId: 'org-1' },
      manual: '# Manual',
      userFile: 'About you',
      seed: { soul: 'Soul', memory: '# Memory' },
      turnId: 'd0c6e4f2-3041-4c5d-8e6f-70819203b4c7',
    };
    const sent = BotTurnLinkMapper.toTurnMessage({ ...START, systemPrompt: '', files });
    expect(botTurnSchema.strict().parse(sent)).toMatchObject({
      manual: '# Manual',
      userFile: 'About you',
      seed: files.seed,
      bot: files.bot,
      turnId: files.turnId,
    });
    expect(sent).not.toHaveProperty('systemPrompt');
  });

  // What breaks this: a call answered on another turn's command (its cards
  // land in the wrong chat), arguments handed to the tool as text, or a
  // runner too old for the tools told it has them.
  it('runs a host turn’s tool calls here, on its own command, and offers tools only to a runner that carries them', async () => {
    const call = vi.fn(async () => ({ text: 'Reacted.', isError: false, images: [], steered: '' }));
    const tools: HostTurnTools = { list: [], call };
    const { adapter, link, streams } = harness(['bot.turn', 'bot.tools']);
    void collect(adapter.start({ ...START, tools }, new AbortController().signal));
    await vi.waitFor(() => expect(link.send).toHaveBeenCalled());
    const { commandId, tools: offered } = sentTurn(link);
    expect(offered).toBe(true);
    streams.deliver(HOST, {
      type: 'bot.tool.call',
      commandId,
      requestId: '5f0c6f3e-3333-4c5d-8e6f-70819203b4c5',
      name: 'react',
      arguments: '{"emoji":"👍"}',
      toolUseId: 'toolu_1',
    });
    await vi.waitFor(() => expect(link.send).toHaveBeenCalledTimes(2));
    expect(call).toHaveBeenCalledWith('react', { emoji: '👍' }, 'toolu_1', expect.any(AbortSignal));
    expect(botToolResultSchema.parse(vi.mocked(link.send).mock.calls[1]?.[0])).toMatchObject({
      commandId,
      requestId: '5f0c6f3e-3333-4c5d-8e6f-70819203b4c5',
      text: 'Reacted.',
      isError: false,
    });

    const old = harness(['bot.turn']);
    void collect(old.adapter.start({ ...START, tools }, new AbortController().signal));
    await vi.waitFor(() => expect(old.link.send).toHaveBeenCalled());
    expect(sentTurn(old.link).tools).toBeUndefined();
  });

  // What breaks this: a catalog past the frame the runner reads, which closes
  // the whole link, or a fit that cuts the always-loaded tools' words.
  it('lists a catalog too big for one frame by cutting the deferred tools’ descriptions, never the always-loaded ones', () => {
    const long = 'x'.repeat(15_000);
    const list = Array.from({ length: 60 }, (_, i) => ({
      name: `tool_${i}`,
      description: long,
      inputSchema: { type: 'object' as const },
      readOnly: false,
      alwaysLoad: i === 0,
    }));
    const listed = BotTurnLinkMapper.toToolsListed(
      '5f0c6f3e-6666-4c5d-8e6f-70819203b4c5',
      '5f0c6f3e-4444-4c5d-8e6f-70819203b4c5',
      { list, call: vi.fn() },
    );
    expect(Buffer.byteLength(JSON.stringify(listed))).toBeLessThanOrEqual(LINK_MAX_FRAME_BYTES);
    expect(botToolListedSchema.parse(listed).tools).toHaveLength(60);
    expect(listed.tools[0]?.description).toBe(long);
    expect(listed.tools[1]?.description.length).toBeLessThan(long.length);
  });

  // What breaks this: arguments that are not JSON thrown at the tool, or an
  // answer past the line the runner reads: Claude Code writes the result
  // twice in one stream-json line, and the runner drops a line past its
  // limit whole, so the chat never sees the call end.
  it('answers a call with arguments that are not JSON as an error, and fits a big answer in one transcript line', async () => {
    const message = {
      type: 'bot.tool.call' as const,
      commandId: '5f0c6f3e-6666-4c5d-8e6f-70819203b4c5',
      requestId: '5f0c6f3e-5555-4c5d-8e6f-70819203b4c5',
      name: 'react',
      arguments: '{not json',
    };
    const call = vi.fn();
    const signal = new AbortController().signal;
    await expect(answerToolCall(message, { list: [], call }, signal)).resolves.toMatchObject({
      isError: true,
    });
    expect(call).not.toHaveBeenCalled();

    const picture = { data: 'a'.repeat(290_000), mimeType: 'image/png' };
    const big = await answerToolCall(
      { ...message, arguments: '{}' },
      {
        list: [],
        call: async () => ({
          text: '🙂'.repeat(150_000),
          isError: false,
          images: [picture, picture, picture],
          steered: '',
        }),
      },
      signal,
    );
    expect(Buffer.byteLength(JSON.stringify(big))).toBeLessThanOrEqual(LINK_MAX_FRAME_BYTES);
    const fitted = botToolResultSchema.parse(big);
    expect(fitted.text.startsWith('🙂')).toBe(true);
    expect(fitted.text).toContain('(The result was cut');
    expect(fitted.images).toBeUndefined();
    // The user event Claude Code writes for a result: the content, then `tool_use_result`.
    const content = [
      { type: 'text', text: fitted.text },
      ...(fitted.images ?? []).map((image) => ({ type: 'image', source: image })),
    ];
    const line = JSON.stringify({
      type: 'user',
      message: {
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: 'toolu_01AbCdEfGhIjKlMnOpQrStUv', content }],
      },
      parent_tool_use_id: null,
      session_id: '5f0c6f3e-7777-4c5d-8e6f-70819203b4c5',
      uuid: '5f0c6f3e-8888-4c5d-8e6f-70819203b4c5',
      tool_use_result: content,
    });
    expect(Buffer.byteLength(line)).toBeLessThanOrEqual(BOT_TURN_OUTPUT_LINE_MAX_CHARS);

    const small = { data: 'a'.repeat(20_000), mimeType: 'image/png' };
    const kept = await answerToolCall(
      { ...message, arguments: '{}' },
      {
        list: [],
        call: async () => ({
          text: 'Shot.',
          isError: false,
          images: [small, picture],
          steered: '',
        }),
      },
      signal,
    );
    expect(kept.images).toEqual([small]);
    expect(kept.text).toContain('(An image was too large');
  });

  // What breaks this: the person's message, already taken from the queue
  // and reported delivered, cut away with the end of a long result.
  it('keeps the messages the person sent meanwhile whole when it cuts a long result', async () => {
    const steered =
      '\n\n[The person wrote while you worked]\nStop, use the March invoices instead.';
    const answer = await answerToolCall(
      {
        type: 'bot.tool.call',
        commandId: '5f0c6f3e-6666-4c5d-8e6f-70819203b4c5',
        requestId: '5f0c6f3e-5555-4c5d-8e6f-70819203b4c5',
        name: 'read_mail',
        arguments: '{}',
      },
      {
        list: [],
        call: async () => ({ text: 'x'.repeat(80_000), isError: false, images: [], steered }),
      },
      new AbortController().signal,
    );
    expect(answer.text.startsWith('x')).toBe(true);
    expect(answer.text).toContain('(The result was cut');
    expect(answer.text.endsWith(steered)).toBe(true);
  });

  // What breaks this: a message from the person that alone is past the line,
  // sent whole anyway: the runner drops the line, and the call never ends in
  // the chat although the message was taken from the queue.
  it('fits the line even when what the person sent alone is past it, keeping its start', async () => {
    const steered = `\n\n<person-sent-while-you-worked>\n${'y'.repeat(80_000)}\n</person-sent-while-you-worked>`;
    const answer = await answerToolCall(
      {
        type: 'bot.tool.call',
        commandId: '5f0c6f3e-6666-4c5d-8e6f-70819203b4c5',
        requestId: '5f0c6f3e-5555-4c5d-8e6f-70819203b4c5',
        name: 'react',
        arguments: '{}',
      },
      { list: [], call: async () => ({ text: 'Reacted.', isError: false, images: [], steered }) },
      new AbortController().signal,
    );
    expect(2 * Buffer.byteLength(JSON.stringify({ text: answer.text, images: [] }))).toBeLessThan(
      BOT_TURN_OUTPUT_LINE_MAX_CHARS,
    );
    expect(answer.text).toContain('<person-sent-while-you-worked>\nyyy');
    expect(answer.text).toContain('it is in the chat.)');
  });

  // What breaks this: a call still running after its turn ended (a session
  // it waits on, a mail it sends) that goes on spending, and answers a
  // command nobody reads.
  it('stops the tool calls a turn started when the turn ends, and sends nothing for them', async () => {
    let seen: AbortSignal | undefined;
    const call = vi.fn(
      (_name: string, _input: unknown, _id: string | undefined, signal: AbortSignal) =>
        new Promise<ToolAnswer>((resolve) => {
          seen = signal;
          signal.addEventListener('abort', () =>
            resolve({ text: 'Stopped.', isError: true, images: [], steered: '' }),
          );
        }),
    );
    const { adapter, link, streams } = harness(['bot.turn', 'bot.tools']);
    const done = collect(
      adapter.start({ ...START, tools: { list: [], call } }, new AbortController().signal),
    );
    await vi.waitFor(() => expect(link.send).toHaveBeenCalled());
    const { commandId } = sentTurn(link);
    streams.deliver(HOST, {
      type: 'bot.tool.call',
      commandId,
      requestId: '5f0c6f3e-3333-4c5d-8e6f-70819203b4c5',
      name: 'wait_for_session',
      arguments: '{}',
    });
    await vi.waitFor(() => expect(call).toHaveBeenCalled());
    expect(seen?.aborted).toBe(false);
    streams.deliver(HOST, {
      type: 'bot.turn.ended',
      commandId,
      exitCode: 0,
      stopped: false,
      timedOut: false,
      outputs: 0,
      stderr: '',
      durationMs: 1,
    });
    await done;
    expect(seen?.aborted).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(link.send).toHaveBeenCalledTimes(1);
  });
});
