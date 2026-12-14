import { describe, expect, it } from 'vitest';
import type { BotEngineEvent, BotTurnRequest } from '../bot-engine';
import { createBotEngine, engineCapabilities } from '../bot-engine.factory';
import {
  type HostTurnChunk,
  type HostTurnStart,
  HostTurnTransport,
} from '../claude/claude-host-bot-engine';
import { BUILT_IN_TOOLS } from '../claude/claude-options';

/**
 * What the prompt may promise of the engine itself. A bot told it can search
 * the web on an engine that cannot would make up what it "found".
 */
describe('engineCapabilities', () => {
  it('promises the Claude engines web search and a to-do list, the built-ins they keep', () => {
    expect(BUILT_IN_TOOLS).toEqual(['WebSearch', 'TodoWrite']);
    for (const provider of ['anthropic', 'glm'] as const) {
      expect(engineCapabilities(provider)).toEqual([
        'Search the web (web search).',
        'Keep a short to-do list of your own steps for this turn.',
      ]);
    }
  });

  // What breaks this: a DeepSeek bot told it can search the web, which its
  // endpoint does not serve, and making up what it "found".
  it('promises a DeepSeek bot its to-do list and no web search', () => {
    expect(engineCapabilities('deepseek')).toEqual([
      'Keep a short to-do list of your own steps for this turn.',
    ]);
  });

  it('promises the OpenAI engine nothing of its own', () => {
    expect(engineCapabilities('openai')).toEqual([]);
    expect(engineCapabilities('chatgpt')).toEqual([]);
    expect(engineCapabilities('xai')).toEqual([]);
  });
});

/**
 * Where a turn runs. A turn that names its host must never fall through to the
 * engine in the API, which would answer with the bot's other self.
 */
describe('createBotEngine', () => {
  class EndingTransport extends HostTurnTransport {
    readonly started: HostTurnStart[] = [];
    async *start(start: HostTurnStart): AsyncGenerator<HostTurnChunk> {
      this.started.push(start);
      yield { type: 'ended', exitCode: 1, stopped: false, timedOut: false, stderr: 'nope' };
    }
  }

  const turn = (over: Partial<BotTurnRequest> = {}): BotTurnRequest => ({
    provider: 'anthropic',
    apiKey: 'sk-test',
    model: 'model-under-test',
    systemPrompt: 'You are a test.',
    history: [],
    message: 'hello',
    tools: [],
    signal: new AbortController().signal,
    host: { hostId: 'host-1', home: 'bot-1', remember: async () => {} },
    ...over,
  });

  async function collect(events: AsyncIterable<BotEngineEvent>): Promise<BotEngineEvent[]> {
    const all: BotEngineEvent[] = [];
    for await (const event of events) all.push(event);
    return all;
  }

  it('runs a turn that names its host on that host', async () => {
    const transport = new EndingTransport();
    await collect(createBotEngine(transport).run(turn()));
    expect(transport.started).toEqual([
      expect.objectContaining({ hostId: 'host-1', home: 'bot-1' }),
    ]);
  });

  it('fails a turn that names its host when the server has no way to hosts, instead of running it here', async () => {
    const events = await collect(createBotEngine().run(turn()));
    expect(events).toEqual([expect.objectContaining({ type: 'done', reason: 'failed' })]);
  });
});
